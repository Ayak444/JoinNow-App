"""Member-owned collections, reviewed waitlists and private attendance records."""
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import re
from urllib.parse import urlsplit

ACTIVE_QUEUE = ('WAITING', 'APPROVED', 'OFFERED')
TZ = timezone(timedelta(hours=8))
UNHANDLED = object()


class EngagementError(Exception):
    def __init__(self, message, status=400):
        self.message, self.status = message, status


@dataclass
class CalendarFile:
    body: bytes
    filename: str


def escape_text(value):
    return str(value).replace('\\', '\\\\').replace('\r\n', '\n').replace('\r', '\n').replace('\n', '\\n').replace(';', '\\;').replace(',', '\\,')


def fold(line):
    result, part = [], ''
    for char in line:
        if len((part + char).encode('utf-8')) > 75:
            result.append(part)
            part = ' '
        part += char
    return '\r\n'.join(result + [part])


def calendar_file(a, base, current):
    parts = urlsplit(base)
    if parts.scheme not in ('http', 'https') or not parts.hostname or parts.username or parts.password or parts.query or parts.fragment:
        raise EngagementError('行事曆網址尚未正確設定', 503)
    link = base.rstrip('/') + '/?activity=' + str(a['id'])
    start, end = (datetime.fromisoformat(a[k]).astimezone(TZ).strftime('%Y%m%dT%H%M%S') for k in ('start', 'end'))
    description = a['description'] + '\n\n活動詳情：' + link + '\n時間皆為臺北時間。單次匯入後，活動異動請重新下載確認。'
    lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JoinNow//Activities//ZH-TW', 'CALSCALE:GREGORIAN',
             'X-WR-TIMEZONE:Asia/Taipei', 'BEGIN:VTIMEZONE', 'TZID:Asia/Taipei', 'BEGIN:STANDARD',
             'DTSTART:19700101T000000', 'TZOFFSETFROM:+0800', 'TZOFFSETTO:+0800', 'TZNAME:CST',
             'END:STANDARD', 'END:VTIMEZONE', 'BEGIN:VEVENT',
             f'UID:joinnow-activity-{a["id"]}@{parts.hostname}',
             'DTSTAMP:' + current.astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ'),
             'DTSTART;TZID=Asia/Taipei:' + start, 'DTEND;TZID=Asia/Taipei:' + end,
             'SUMMARY:' + escape_text(a['title']), 'LOCATION:' + escape_text(a['location']),
             'DESCRIPTION:' + escape_text(description), 'URL:' + link, 'STATUS:CONFIRMED',
             'TRANSP:OPAQUE', 'END:VEVENT', 'END:VCALENDAR']
    return CalendarFile(('\r\n'.join(fold(line) for line in lines) + '\r\n').encode('utf-8'), f'joinnow-{a["id"]}.ics')


def reserved(db, aid, current):
    return db.execute("SELECT COUNT(*) FROM waitlist_entries WHERE activity_id=? AND status='OFFERED' AND offer_expires>?", (aid, current.isoformat(timespec='seconds'))).fetchone()[0]


def sync(db, aid, current, notify):
    """Called in the shared write transaction; offers reserve seats until accepted/expired."""
    a = db.execute('SELECT * FROM activities WHERE id=?', (aid,)).fetchone()
    clock = current.isoformat(timespec='seconds')
    entries = db.execute("SELECT * FROM waitlist_entries WHERE activity_id=? AND status IN ('WAITING','APPROVED','OFFERED') ORDER BY id", (aid,)).fetchall()
    closed = a['status'] == 'COMPLETED' or a['cancelled_at'] or datetime.fromisoformat(a['deadline']) <= current
    for row in entries:
        expired = row['status'] == 'OFFERED' and row['offer_expires'] <= clock
        from interactions import blocked
        if closed or expired or blocked(db,a['host_id'],row['member_id']):
            db.execute("UPDATE waitlist_entries SET status='EXPIRED',updated=?,offer_expires=NULL WHERE id=?", (clock, row['id']))
            notify(db, row['member_id'], aid, f'「{a["title"]}」的候補已結束。' if closed else f'「{a["title"]}」的遞補確認期限已過，保留名額已釋出。', kind='activity')
        elif a['status'] == 'CLOSED' and row['status'] == 'OFFERED':
            db.execute("UPDATE waitlist_entries SET status='APPROVED',updated=?,offer_expires=NULL WHERE id=?", (clock, row['id']))
            notify(db, row['member_id'], aid, f'「{a["title"]}」暫停招募，遞補邀請已收回，候補順序仍保留。', kind='activity')
    if closed or a['status'] != 'OPEN':
        return
    confirmed = db.execute("SELECT COUNT(*) FROM participations WHERE activity_id=? AND status='ACTIVE'", (aid,)).fetchone()[0]
    free = a['capacity'] - confirmed - reserved(db, aid, current)
    if free <= 0:
        return
    expiry = min(current + timedelta(minutes=a['offer_minutes']), datetime.fromisoformat(a['deadline'])).isoformat(timespec='seconds')
    eligible = db.execute("SELECT * FROM waitlist_entries WHERE activity_id=? AND status='APPROVED' ORDER BY id LIMIT ?", (aid, free)).fetchall()
    for row in eligible:
        db.execute("UPDATE waitlist_entries SET status='OFFERED',updated=?,offer_expires=? WHERE id=?", (clock, expiry, row['id']))
        notify(db, row['member_id'], aid, f'「{a["title"]}」有名額了！請在 {expiry[:16].replace("T", " ")}（臺北時間）前確認遞補；尚未確認前不算正式加入。', kind='application')


def maintain(db, current, notify):
    ids = [r[0] for r in db.execute("SELECT DISTINCT activity_id FROM waitlist_entries WHERE status IN ('WAITING','APPROVED','OFFERED')")]
    for aid in ids:
        sync(db, aid, current, notify)


def decorate(db, a, user, current):
    a['reserved'] = reserved(db, a['id'], current)
    a['remaining'] = max(0, a['capacity'] - a['confirmed'] - a['reserved'])
    a['recruiting'] = a['status'] == 'OPEN' and datetime.fromisoformat(a['deadline']) > current
    a['joinable'] = a['recruiting'] and a['remaining'] > 0
    a['saved'] = bool(user and db.execute('SELECT 1 FROM favorites WHERE activity_id=? AND member_id=?', (a['id'], user['id'])).fetchone())
    a['my_waitlist'] = None
    a['can_download_calendar'] = bool(a['start'] and a['status']!='CANCELLED' and user and (a['host_id'] == user['id'] or a.get('my_participation')))
    if not user:
        return
    row = db.execute('SELECT * FROM waitlist_entries WHERE activity_id=? AND member_id=? ORDER BY id DESC LIMIT 1', (a['id'], user['id'])).fetchone()
    if row:
        row = dict(row)
        row['position'] = db.execute("SELECT COUNT(*) FROM waitlist_entries WHERE activity_id=? AND status IN ('WAITING','APPROVED','OFFERED') AND id<=?", (a['id'], row['id'])).fetchone()[0] if row['status'] in ACTIVE_QUEUE else None
        row['offer_valid'] = bool(row['status'] == 'OFFERED' and row['offer_expires'] > current.isoformat(timespec='seconds') and a['recruiting'])
        a['my_waitlist'] = row
    if a['host_id'] == user['id']:
        a['waitlist'] = [dict(r) for r in db.execute('SELECT w.*,m.name FROM waitlist_entries w JOIN members m ON m.id=w.member_id WHERE activity_id=? ORDER BY w.id', (a['id'],))]
        for p in a.get('participations', []):
            record = db.execute('SELECT status,updated FROM attendance WHERE participation_id=?', (p['id'],)).fetchone()
            p['attendance'] = dict(record) if record else None
        a['attendance_open'] = bool(a['start']) and a['status']!='CANCELLED' and datetime.fromisoformat(a['start']) - timedelta(hours=1) <= current
    if a.get('my_participation'):
        record = db.execute('SELECT status,updated FROM attendance WHERE participation_id=?', (a['my_participation']['id'],)).fetchone()
        a['my_attendance'] = dict(record) if record else None


def route(db, path, method, data, user, current, base, activity, notify, categories):
    aid_match = re.fullmatch(r'/api/activities/(\d+)/(calendar\.ics|favorite|waitlist|waitlist/refresh)', path)
    wait_match = re.fullmatch(r'/api/waitlist/(\d+)/(review|accept|cancel)', path)
    attendance_match = re.fullmatch(r'/api/participations/(\d+)/attendance', path)
    if not (aid_match or wait_match or attendance_match or path == '/api/follows'):
        return UNHANDLED
    clock = current.isoformat(timespec='seconds')
    if aid_match:
        aid, action = int(aid_match[1]), aid_match[2]
        a = activity(db, aid)
        if action == 'calendar.ics' and method == 'GET':
            if a['host_id'] != user['id'] and not db.execute("SELECT 1 FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'", (aid, user['id'])).fetchone():
                raise EngagementError('僅發起人與已核准且仍在活動中的夥伴可下載行事曆', 403)
            if a['status']=='CANCELLED':
                raise EngagementError('活動已取消',409)
            if not a['start']:
                raise EngagementError('時間確認後即可加入行事曆',409)
            return calendar_file(a, base, current)
        if action == 'favorite' and method == 'POST':
            saved = data.get('saved')
            if type(saved) is not bool:
                raise EngagementError('請提供有效收藏狀態')
            if saved:
                db.execute('INSERT OR IGNORE INTO favorites(member_id,activity_id,created) VALUES(?,?,?)', (user['id'], aid, clock))
            else:
                db.execute('DELETE FROM favorites WHERE member_id=? AND activity_id=?', (user['id'], aid))
            return {'ok': True, 'saved': saved}
        if action == 'waitlist/refresh' and method == 'POST':
            if a['host_id'] != user['id'] and not db.execute('SELECT 1 FROM waitlist_entries WHERE activity_id=? AND member_id=? LIMIT 1', (aid,user['id'])).fetchone():
                raise EngagementError('只有發起人或本場候補夥伴可以更新候補狀態',403)
            sync(db,aid,current,notify)
            return {'ok':True}
        if action == 'waitlist' and method == 'POST':
            from interactions import blocked
            if blocked(db,user['id'],a['host_id']):raise EngagementError('目前無法加入這場活動。',403)
            sync(db, aid, current, notify)
            a = activity(db, aid)
            if a['status'] != 'OPEN' or datetime.fromisoformat(a['deadline']) <= current or a['remaining'] > 0:
                raise EngagementError('只有仍在招募且額滿的活動可加入候補', 409)
            if db.execute("SELECT 1 FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'", (aid, user['id'])).fetchone() or db.execute("SELECT 1 FROM applications WHERE activity_id=? AND member_id=? AND status='PENDING'", (aid, user['id'])).fetchone():
                raise EngagementError('已有有效參與或待審申請，無須重複候補', 409)
            message = data.get('message', '')
            if not isinstance(message, str) or len(message) > 1000:
                raise EngagementError('候補留言最多 1000 字')
            requires_review = bool(a['approval_required'])
            cursor = db.execute('INSERT INTO waitlist_entries(activity_id,member_id,message,created,updated,status) VALUES(?,?,?,?,?,?)',
                                (aid,user['id'],message.strip(),clock,clock,'WAITING' if requires_review else 'APPROVED'))
            notify(db,a['host_id'],aid,f'{user["name"]} 加入「{a["title"]}」候補。'+('請先審核參與資格。' if requires_review else ''),kind='application')
            return {'ok': True, 'id': cursor.lastrowid}
    if wait_match and method == 'POST':
        wid, action = int(wait_match[1]), wait_match[2]
        row = db.execute('SELECT * FROM waitlist_entries WHERE id=?', (wid,)).fetchone()
        if not row:
            raise EngagementError('找不到候補紀錄', 404)
        a = activity(db, row['activity_id'])
        if action == 'review':
            if a['host_id'] != user['id']:
                raise EngagementError('僅發起人可審核候補', 403)
        elif row['member_id'] != user['id']:
            raise EngagementError('只能操作自己的候補紀錄', 403)
        from interactions import blocked
        if (action=='accept' or data.get('decision')=='APPROVED') and blocked(db,a['host_id'],row['member_id']):raise EngagementError('目前無法加入這場活動。',403)
        sync(db, a['id'], current, notify)
        row = db.execute('SELECT * FROM waitlist_entries WHERE id=?', (wid,)).fetchone()
        if action == 'review':
            decision = data.get('decision')
            if row['status'] != 'WAITING' or decision not in ('APPROVED', 'REJECTED'):
                raise EngagementError('此候補已處理或審核結果無效', 409)
            db.execute('UPDATE waitlist_entries SET status=?,updated=? WHERE id=?', (decision, clock, wid))
            notify(db, row['member_id'], a['id'], f'「{a["title"]}」候補資格已通過，將依通過資格者的候補先後順序遞補。' if decision == 'APPROVED' else f'「{a["title"]}」的候補申請已婉拒。', kind='application')
        elif action == 'cancel':
            if row['status'] not in ACTIVE_QUEUE:
                raise EngagementError('這筆候補已結束', 409)
            db.execute("UPDATE waitlist_entries SET status='CANCELLED',updated=?,offer_expires=NULL WHERE id=?", (clock, wid))
            notify(db, a['host_id'], a['id'], f'{user["name"]} 已取消「{a["title"]}」候補。', kind='application')
        else:
            if row['status'] != 'OFFERED' or not a['status'] == 'OPEN' or row['offer_expires'] <= clock or datetime.fromisoformat(a['deadline']) <= current:
                raise EngagementError('遞補邀請已失效，請重新整理查看進度', 409)
            active = db.execute("SELECT COUNT(*) FROM participations WHERE activity_id=? AND status='ACTIVE'", (a['id'],)).fetchone()[0]
            if active >= a['capacity']:
                raise EngagementError('名額已滿，請重新整理', 409)
            db.execute('INSERT INTO participations(activity_id,member_id) VALUES(?,?)', (a['id'], user['id']))
            from product_metrics import count
            count(db,user['id'],'join_success',current)
            db.execute("UPDATE waitlist_entries SET status='JOINED',updated=?,offer_expires=NULL WHERE id=?", (clock, wid))
            notify(db, a['host_id'], a['id'], f'{user["name"]} 已確認遞補「{a["title"]}」。', kind='application')
            notify(db, user['id'], a['id'], f'你已正式加入「{a["title"]}」。'+('可以下載行事曆了。' if a['start'] else '請留意發起人更新活動時間。'), kind='application')
        sync(db, a['id'], current, notify)
        return {'ok': True}
    if attendance_match and method == 'POST':
        p = db.execute('SELECT * FROM participations WHERE id=?', (int(attendance_match[1]),)).fetchone()
        if not p:
            raise EngagementError('找不到參與紀錄', 404)
        a = activity(db, p['activity_id'])
        if a['host_id'] != user['id']:
            raise EngagementError('僅發起人可登記出席', 403)
        mark = data.get('status')
        if mark not in ('PRESENT', 'ABSENT', 'UNMARKED'):
            raise EngagementError('出席狀態無效')
        if p['status'] != 'ACTIVE' or not a['start'] or a['status']=='CANCELLED' or datetime.fromisoformat(a['start']) - timedelta(hours=1) > current:
            raise EngagementError('活動開始前一小時起，才能登記仍有效的參與者', 409)
        old = db.execute('SELECT status FROM attendance WHERE participation_id=?', (p['id'],)).fetchone()
        if (old['status'] if old else 'UNMARKED') == mark:
            return {'ok': True}
        db.execute('DELETE FROM checkin_tickets WHERE participation_id=?',(p['id'],))
        db.execute('DELETE FROM attendance WHERE participation_id=?', (p['id'],))
        if mark != 'UNMARKED':
            db.execute('INSERT INTO attendance(participation_id,status,updated,updated_by) VALUES(?,?,?,?)', (p['id'], mark, clock, user['id']))
        if p['member_id'] != user['id']:
            label = {'PRESENT': '已出席', 'ABSENT': '未出席', 'UNMARKED': '待確認'}[mark]
            notify(db, p['member_id'], a['id'], f'「{a["title"]}」的出席紀錄已更新為{label}；若有疑問請向發起人確認。', kind='activity')
        return {'ok': True, 'status': mark}
    if path == '/api/follows':
        if method == 'GET':
            return {'categories': [r[0] for r in db.execute('SELECT category FROM category_follows WHERE member_id=? ORDER BY category', (user['id'],))]}
        if method == 'POST':
            category, following = data.get('category'), data.get('following')
            if category not in categories or type(following) is not bool:
                raise EngagementError('請選擇有效分類與追蹤狀態')
            if following:
                db.execute('INSERT OR IGNORE INTO category_follows(member_id,category,created) VALUES(?,?,?)', (user['id'], category, clock))
            else:
                db.execute('DELETE FROM category_follows WHERE member_id=? AND category=?', (user['id'], category))
            return {'ok': True, 'following': following}
    raise EngagementError('不支援此操作', 405)
