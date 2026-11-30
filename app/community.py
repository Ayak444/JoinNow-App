"""Activity-specific conversation and an authenticated calendar feed."""
import re
from datetime import datetime, timedelta

from engagement import EngagementError
from moderation import eligible, text
from interactions import blocked


UNHANDLED=object()
VISIBLE_MESSAGE = """NOT EXISTS(SELECT 1 FROM member_blocks b WHERE
    (b.owner_id=? AND b.target_id=m.member_id) OR (b.target_id=? AND b.owner_id=m.member_id))"""


def conflicts(db, activity, uid):
    if not activity['start'] or activity['status']=='CANCELLED':
        return []
    return [dict(row) for row in db.execute("""SELECT a.id,a.title,a.start,a.end FROM participations p
        JOIN activities a ON a.id=p.activity_id WHERE p.member_id=? AND p.status='ACTIVE' AND a.id<>?
        AND a.cancelled_at IS NULL AND a.status<>'COMPLETED' AND a.start<>''
        AND julianday(a.start)<julianday(?) AND julianday(a.end)>julianday(?)
        ORDER BY a.start LIMIT 3""",(uid,activity['id'],activity['end'],activity['start']))]


def calendar(db, member, value, current):
    if not re.fullmatch(r'20\d\d-(0[1-9]|1[0-2])',value):
        raise EngagementError('請選擇有效的年月。')
    year,month=map(int,value.split('-'))
    start=datetime(year,month,1,tzinfo=current.tzinfo).isoformat()
    end=datetime(year+(month==12),month%12+1,1,tzinfo=current.tzinfo).isoformat()
    rows=db.execute("""SELECT a.id,a.title,a.start,a.end,a.location,p.role FROM participations p
        JOIN activities a ON a.id=p.activity_id WHERE p.member_id=? AND p.status='ACTIVE'
        AND a.cancelled_at IS NULL AND a.start<>'' AND julianday(a.start)<julianday(?) AND julianday(a.end)>julianday(?)
        ORDER BY a.start,a.id LIMIT 101""",(member,end,start)).fetchall()
    return {'month':value,'items':[dict(row) for row in rows[:100]],'truncated':len(rows)>100}


def messages(db, aid, before, viewer):
    if before is not None and (not before.isdigit() or not 0<int(before)<2147483648):
        raise EngagementError('聊天分頁值無效。')
    query=f"""SELECT m.*,u.name FROM activity_messages m JOIN members u ON u.id=m.member_id
        WHERE m.activity_id=? AND {VISIBLE_MESSAGE}"""
    args=[aid,viewer,viewer]
    if before:
        query+=' AND m.id<?'
        args.append(int(before))
    rows=db.execute(query+' ORDER BY m.id DESC LIMIT 41',args).fetchall()
    pinned=db.execute(query.split(' AND m.id<?')[0]+' AND m.pinned=1',(aid,viewer,viewer)).fetchone()
    return {'messages':[dict(row) for row in reversed(rows[:40])],
            'pinned':dict(pinned) if pinned else None,
            'next_before':rows[39]['id'] if len(rows)>40 else None}


def latest_announcements(db, activity_ids, viewer):
    """Read one visible announcement per activity for the viewer's active plans."""
    if not activity_ids:
        return {}
    marks=','.join('?' for _ in activity_ids)
    rows=db.execute(f"""SELECT a.id activity_id,latest.body,latest.created FROM activities a
        JOIN activity_messages latest ON latest.id=(
            SELECT m.id FROM activity_messages m
            WHERE m.activity_id=a.id AND m.kind='announcement' AND {VISIBLE_MESSAGE}
            ORDER BY m.id DESC LIMIT 1)
        WHERE a.id IN ({marks}) AND (a.host_id=? OR EXISTS(
            SELECT 1 FROM participations p WHERE p.activity_id=a.id AND p.member_id=? AND p.status='ACTIVE'
        ))""", (viewer,viewer,*activity_ids,viewer,viewer))
    return {row['activity_id']:{'body':row['body'],'created':row['created']} for row in rows}


def route(db,path,method,data,user,current,activity,notify,q):
    if path=='/api/calendar' and method=='GET':
        return calendar(db,user['id'],q.get('month',current.strftime('%Y-%m')),current)
    match=re.fullmatch(r'/api/activities/(\d+)/chat(/pin)?',path)
    if not match:
        return UNHANDLED
    a=activity(db,int(match[1]))
    member=user['id']
    host=a['host_id']==member
    if not eligible(db,a,member):
        raise EngagementError('活動主辦人與已加入的夥伴可以查看交流內容。',403)
    if method=='GET' and not match[2]:
        return messages(db,a['id'],q.get('before'),member)
    if a['status']=='CANCELLED':
        raise EngagementError('活動已取消，交流內容可供查閱。',409)
    if match[2] and method=='PATCH':
        if not host:
            raise EngagementError('只有主辦人可置頂訊息。',403)
        mid=data.get('message_id')
        if mid is not None and (type(mid) is not int or not db.execute(
            'SELECT 1 FROM activity_messages WHERE id=? AND activity_id=?',(mid,a['id'])).fetchone()):
            raise EngagementError('找不到這個活動的訊息。',404)
        db.execute('UPDATE activity_messages SET pinned=0 WHERE activity_id=? AND pinned=1',(a['id'],))
        if mid:
            db.execute('UPDATE activity_messages SET pinned=1 WHERE id=? AND activity_id=?',(mid,a['id']))
        return {'ok':True}
    if match[2] or method!='POST':
        raise EngagementError('不支援此操作。',405)
    kind=data.get('kind','chat')
    if kind not in ('chat','announcement'):
        raise EngagementError('訊息類型無效。')
    if kind=='announcement' and not host:
        raise EngagementError('只有主辦人可發布公告。',403)
    body=text(data,'message',1200)
    key=data.get('request_id')
    if not isinstance(key,str) or not re.fullmatch(r'[0-9a-f-]{36}',key):
        raise EngagementError('請重新送出訊息。')
    previous=db.execute('SELECT id,body,kind FROM activity_messages WHERE activity_id=? AND member_id=? AND request_id=?',
                        (a['id'],member,key)).fetchone()
    if previous:
        if previous['body']!=body or previous['kind']!=kind:
            raise EngagementError('訊息內容已變更，請重新送出。',409)
        return {'ok':True,'id':previous['id']}
    since=(current-timedelta(minutes=1)).isoformat(timespec='seconds')
    if db.execute('SELECT COUNT(*) FROM activity_messages WHERE member_id=? AND created>?',(member,since)).fetchone()[0]>=8:
        raise EngagementError('訊息送得太快，請稍候再試。',429)
    mid=db.execute("""INSERT INTO activity_messages(activity_id,member_id,kind,body,created,request_id)
        VALUES(?,?,?,?,?,?)""",(a['id'],member,kind,body,current.isoformat(timespec='seconds'),key)).lastrowid
    if kind=='announcement':
        for p in db.execute("SELECT member_id FROM participations WHERE activity_id=? AND status='ACTIVE' AND role<>'HOST'",(a['id'],)):
            if blocked(db,member,p['member_id']):continue
            notify(db,p['member_id'],a['id'],f'「{a["title"]}」有新公告：{body[:120]}',
                   f'announcement:{mid}:{p["member_id"]}',kind='activity')
    return {'ok':True,'id':mid}
