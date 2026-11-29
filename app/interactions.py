"""Private member boundaries and post-event feedback."""
import re
from datetime import datetime, timedelta

from engagement import EngagementError
from moderation import eligible


UNHANDLED = object()


def blocked(db, first, second):
    return bool(db.execute("""SELECT 1 FROM member_blocks WHERE
        (owner_id=? AND target_id=?) OR (owner_id=? AND target_id=?)""",
        (first,second,second,first)).fetchone())


def peers(db, uid):
    return {r[0] for r in db.execute("""SELECT target_id FROM member_blocks WHERE owner_id=?
        UNION SELECT owner_id FROM member_blocks WHERE target_id=?""",(uid,uid))}


def route(db,path,method,data,user,current,activity):
    uid=user['id']
    if path=='/api/blocks' and method=='GET':
        return {'items':[dict(row) for row in db.execute("""SELECT m.id,m.name FROM member_blocks b
            JOIN members m ON m.id=b.target_id WHERE b.owner_id=? ORDER BY m.name,m.id""",(uid,))]}
    match=re.fullmatch(r'/api/blocks/(\d+)(/remove)?',path)
    if match and method=='POST':
        target=int(match[1])
        if target==uid or not db.execute('SELECT 1 FROM members WHERE id=?',(target,)).fetchone():
            raise EngagementError('無法選取這個會員。')
        if match[2]:
            db.execute('DELETE FROM member_blocks WHERE owner_id=? AND target_id=?',(uid,target))
        else:
            db.execute('INSERT OR IGNORE INTO member_blocks(owner_id,target_id) VALUES(?,?)',(uid,target))
        return {'ok':True}
    match=re.fullmatch(r'/api/activities/(\d+)/feedback',path)
    if not match:
        return UNHANDLED
    a=activity(db,int(match[1]))
    if not eligible(db,a,uid):
        raise EngagementError('只有本場參與者可以填寫回饋。',403)
    if a['status']!='COMPLETED' or not a['end'] or datetime.fromisoformat(a['end'])>current:
        raise EngagementError('活動完成後才開放回饋。',409)
    close=datetime.fromisoformat(a['end'])+timedelta(days=14)
    own=db.execute('SELECT experience,held,note FROM event_feedback WHERE activity_id=? AND member_id=?',(a['id'],uid)).fetchone()
    if method=='GET':
        summary=None
        if current>=close:
            counts={r['experience']:r['n'] for r in db.execute('SELECT experience,COUNT(*) n FROM event_feedback WHERE activity_id=? GROUP BY experience',(a['id'],))}
            if sum(counts.values())>=5:
                summary=counts
        return {'mine':dict(own) if own else None,'open':current<close,'summary':summary,'deadline':close.isoformat()}
    if method!='POST' or current>=close:
        raise EngagementError('回饋已截止或操作無效。',409)
    experience,held,note=data.get('experience'),data.get('held'),data.get('note','')
    if experience not in ('good','mixed','poor') or held not in ('yes','no','unsure') or not isinstance(note,str) or len(note)>500:
        raise EngagementError('請確認回饋選項，文字限 500 字以內。')
    db.execute("""INSERT INTO event_feedback(activity_id,member_id,experience,held,note,created) VALUES(?,?,?,?,?,?)
        ON CONFLICT(activity_id,member_id) DO UPDATE SET experience=excluded.experience,held=excluded.held,note=excluded.note""",
        (a['id'],uid,experience,held,note.strip(),current.isoformat()))
    return {'ok':True}
