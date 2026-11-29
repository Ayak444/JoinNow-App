"""Time proposals are independent of RSVPs and occupied seats."""
import hashlib
import os
import re
from datetime import datetime, timedelta, timezone

from engagement import EngagementError
from moderation import eligible

TAIPEI = timezone(timedelta(hours=8))
ANSWERS = ('yes', 'maybe', 'no')


def instant(value):
    try:
        parsed = datetime.fromisoformat(value)
        if parsed.utcoffset() is None:
            raise ValueError
        return parsed.astimezone(TAIPEI).isoformat(timespec='seconds')
    except (TypeError, ValueError, OverflowError):
        raise EngagementError('請提供含時區的有效日期時間。')


def options(db, aid):
    return [dict(row) for row in db.execute(
        'SELECT start,finish FROM poll_options WHERE activity_id=? ORDER BY start', (aid,))]


def revision(rows):
    return hashlib.sha256(repr([(r['start'], r['finish']) for r in rows]).encode()).hexdigest()[:24]


def configure(db, activity, values, current):
    if os.environ.get('JOINNOW_DISABLE_POLLS')=='1':
        raise EngagementError('候選時段目前暫停建立，仍可使用時間待協調。',503)
    if activity['start'] or activity['status'] in ('COMPLETED', 'CANCELLED'):
        raise EngagementError('只有時間待協調的活動可設定投票。', 409)
    if not isinstance(values, list) or not 2 <= len(values) <= 5:
        raise EngagementError('請提供 2 至 5 個候選時段。')
    wanted = {}
    for item in values:
        if not isinstance(item, dict):
            raise EngagementError('候選時段格式不正確。')
        start, finish = instant(item.get('start')), instant(item.get('finish'))
        if start in wanted or not current < datetime.fromisoformat(start) < datetime.fromisoformat(finish):
            raise EngagementError('候選開始時間須在未來且不能重複，結束須晚於開始。')
        wanted[start] = finish
    for row in options(db, activity['id']):
        if wanted.get(row['start']) != row['finish']:
            db.execute('DELETE FROM poll_options WHERE activity_id=? AND start=?', (activity['id'], row['start']))
    for start, finish in wanted.items():
        db.execute('INSERT OR IGNORE INTO poll_options(activity_id,start,finish) VALUES(?,?,?)',
                   (activity['id'], start, finish))


def route(db, match, method, data, user, current, activity, notify, sync):
    a = activity(db, int(match[1]))
    uid, aid, action = user['id'], a['id'], match[2]
    if not eligible(db, a, uid):
        raise EngagementError('加入活動後就能參與時段投票。', 403)
    rows = options(db, aid)
    rev = revision(rows)
    today = current.isoformat(timespec='seconds')
    open_vote = not a['start'] and a['status'] not in ('CANCELLED','COMPLETED') and instant(a['deadline']) > today
    if method == 'GET' and not action:
        counts = db.execute("""SELECT v.start,v.answer,COUNT(*) total FROM poll_votes v JOIN participations p
            ON p.activity_id=v.activity_id AND p.member_id=v.member_id AND p.status='ACTIVE'
            WHERE v.activity_id=? GROUP BY v.start,v.answer""", (aid,))
        totals = {(r['start'],r['answer']):r['total'] for r in counts}
        mine = {r['start']:r['answer'] for r in db.execute(
            'SELECT start,answer FROM poll_votes WHERE activity_id=? AND member_id=?', (aid,uid))}
        return {'options':[dict(r, counts={k:totals.get((r['start'],k),0) for k in ANSWERS},
                                answer=mine.get(r['start'])) for r in rows],
                'open':open_vote, 'revision':rev}
    if method != 'POST':
        raise EngagementError('不支援這個操作。',405)
    if action != 'vote' and a['host_id'] != uid:
        raise EngagementError('只有主辦人可以設定時段。',403)
    if data.get('revision') != rev:
        raise EngagementError('候選時段已變更，請重新開啟投票。',409)
    if action == 'finalize' and a['start'] and a['start']==data.get('start') and a['status'] not in ('CANCELLED','COMPLETED'):
        return {'ok':True}
    if a['start'] or a['status'] in ('CANCELLED','COMPLETED') or (not open_vote and action != 'finalize'):
        raise EngagementError('投票已結束。',409)
    if not action:
        configure(db,a,data.get('options'),current)
    else:
        selected = next((r for r in rows if r['start']==data.get('start') and r['start']>today),None)
        if not selected:
            raise EngagementError('請選擇仍有效的候選時段。',409)
        if action == 'vote':
            if data.get('answer') not in ANSWERS:
                raise EngagementError('請選擇可以、可能或無法參加。')
            db.execute("""INSERT INTO poll_votes(activity_id,start,member_id,answer) VALUES(?,?,?,?)
                ON CONFLICT(activity_id,start,member_id) DO UPDATE SET answer=excluded.answer""",
                (aid,selected['start'],uid,data['answer']))
        else:
            db.execute('UPDATE activities SET start=?,end=?,deadline=?,rescheduled_at=? WHERE id=?',
                       (selected['start'],selected['finish'],min(instant(a['deadline']),selected['start']),today,aid))
            db.execute('DELETE FROM participation_confirmations WHERE participation_id IN (SELECT id FROM participations WHERE activity_id=?)',(aid,))
            people=db.execute("""SELECT member_id FROM participations WHERE activity_id=? AND status='ACTIVE'
                UNION SELECT member_id FROM waitlist_entries WHERE activity_id=? AND status IN ('APPROVED','OFFERED','WAITING')
                UNION SELECT member_id FROM applications WHERE activity_id=? AND status='PENDING'""",(aid,aid,aid))
            for person in people:
                if person['member_id'] != uid:
                    notify(db,person['member_id'],aid,f'「{a["title"]}」已確定時間，請查看活動並確認能否出席。',
                           event_key=f'poll:{aid}:{person["member_id"]}',kind='activity')
            sync(db,aid,current,notify)
    return {'ok':True}


PATH = re.compile(r'/api/activities/(\d+)/poll(?:/(vote|finalize))?')
