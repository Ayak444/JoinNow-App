"""Activity-specific conversation and an authenticated calendar feed."""
import re
from datetime import datetime, timedelta

from engagement import EngagementError
from moderation import eligible, text
from interactions import blocked


UNHANDLED=object()
ARRIVAL_LABELS={'ON_WAY':'已出發','LATE':'晚到 10 分鐘','NEED_DIRECTIONS':'找不到集合點'}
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


def unread_by_activity(db, activity_ids, viewer):
    if not activity_ids:
        return {}
    marks=','.join('?' for _ in activity_ids)
    rows=db.execute(f"""SELECT m.activity_id,COUNT(*) unread,MIN(m.id) first_unread_id
        FROM activity_messages m JOIN activities a ON a.id=m.activity_id
        LEFT JOIN activity_chat_state s ON s.activity_id=m.activity_id AND s.member_id=?
        WHERE m.activity_id IN ({marks}) AND m.member_id<>? AND m.id>COALESCE(s.last_read_id,0)
        AND {VISIBLE_MESSAGE} AND (a.host_id=? OR EXISTS(SELECT 1 FROM participations p
            WHERE p.activity_id=a.id AND p.member_id=? AND p.status='ACTIVE'))
        GROUP BY m.activity_id""",(viewer,*activity_ids,viewer,viewer,viewer,viewer,viewer))
    return {row['activity_id']:{'unread':row['unread'],'first_unread_id':row['first_unread_id']} for row in rows}


def chat_state(db, aid, viewer):
    row=db.execute('SELECT last_read_id,announcements_only FROM activity_chat_state WHERE activity_id=? AND member_id=?',
                   (aid,viewer)).fetchone()
    unread=unread_by_activity(db,[aid],viewer).get(aid,{'unread':0,'first_unread_id':None})
    return {**unread,'last_read_id':row['last_read_id'] if row else 0,
            'announcements_only':bool(row and row['announcements_only'])}


def messages(db, aid, q, viewer):
    before,after=q.get('before'),q.get('after')
    from_unread=q.get('from_unread')=='1'
    if sum(bool(value) for value in (before,after,from_unread))>1 or any(
        not re.fullmatch('[1-9][0-9]{0,9}',value) or int(value)>2147483647
        for value in (before,after) if value is not None
    ):
        raise EngagementError('聊天分頁值無效。')
    state=chat_state(db,aid,viewer)
    query=f"""SELECT m.*,u.name FROM activity_messages m JOIN members u ON u.id=m.member_id
        WHERE m.activity_id=? AND {VISIBLE_MESSAGE}"""
    base=(aid,viewer,viewer)
    pinned=db.execute(query+' AND m.pinned=1',base).fetchone()
    first=state['first_unread_id'] if from_unread else None
    if before:
        rows=db.execute(query+' AND m.id<? ORDER BY m.id DESC LIMIT 41',(*base,int(before))).fetchall()
    elif first or after:
        boundary=int(after)+1 if after else first
        rows=db.execute(query+' AND m.id>=? ORDER BY m.id LIMIT 41',(*base,boundary)).fetchall()
    else:
        rows=db.execute(query+' ORDER BY m.id DESC LIMIT 41',base).fetchall()
    forward=bool(first or after)
    page=rows[:40] if forward else list(reversed(rows[:40]))
    has_older=(not forward and len(rows)>40) or (first and page and db.execute(
        query+' AND m.id<? LIMIT 1',(*base,page[0]['id'])).fetchone())
    return {'messages':[dict(row) for row in page],
            'pinned':dict(pinned) if pinned else None,
            'next_before':page[0]['id'] if has_older else None,
            'has_newer':forward and len(rows)>40,**state}


def mark_read(db, aid, viewer, message_id):
    if type(message_id) is not int or not 1<=message_id<=2147483647 or not db.execute(
        f'SELECT 1 FROM activity_messages m WHERE m.activity_id=? AND m.id=? AND {VISIBLE_MESSAGE}',
        (aid,message_id,viewer,viewer)).fetchone():
        raise EngagementError('找不到這個活動的訊息。',404)
    db.execute("""INSERT INTO activity_chat_state(activity_id,member_id,last_read_id) VALUES(?,?,?)
        ON CONFLICT(activity_id,member_id) DO UPDATE SET last_read_id=excluded.last_read_id
        WHERE activity_chat_state.last_read_id<excluded.last_read_id""",(aid,viewer,message_id))
    state=chat_state(db,aid,viewer)
    if not state['unread']:
        cleared=db.execute("""UPDATE notifications SET read=1
            WHERE member_id=? AND activity_id=? AND read=0 AND event_key LIKE ?""",(viewer,aid,'chat:%'))
        state['notifications_changed']=bool(cleared.rowcount)
    return state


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


def latest_arrivals(db, activity_ids, viewer):
    if not activity_ids:
        return {}
    marks=','.join('?' for _ in activity_ids)
    rows=db.execute(f"""SELECT m.activity_id,m.member_id,u.name,m.arrival_status,m.created
        FROM activity_messages m JOIN members u ON u.id=m.member_id
        JOIN activities a ON a.id=m.activity_id
        WHERE m.activity_id IN ({marks}) AND (a.host_id=? OR m.member_id=?)
        AND m.arrival_status IS NOT NULL AND {VISIBLE_MESSAGE}
        AND (a.host_id=m.member_id OR EXISTS(SELECT 1 FROM participations p
            WHERE p.activity_id=m.activity_id AND p.member_id=m.member_id AND p.status='ACTIVE'))
        AND m.id=(SELECT MAX(latest.id) FROM activity_messages latest
            WHERE latest.activity_id=m.activity_id AND latest.member_id=m.member_id AND latest.arrival_status IS NOT NULL)
        ORDER BY m.id DESC""", (*activity_ids,viewer,viewer,viewer,viewer))
    reports={}
    for row in rows:
        reports.setdefault(row['activity_id'],[]).append({
            'member_id':row['member_id'],'name':row['name'],'status':row['arrival_status'],
            'label':ARRIVAL_LABELS[row['arrival_status']],'created':row['created']})
    return reports


def route(db,path,method,data,user,current,activity,notify,q):
    if path=='/api/calendar' and method=='GET':
        return calendar(db,user['id'],q.get('month',current.strftime('%Y-%m')),current)
    if path=='/api/chat/unread' and method=='GET':
        value=q.get('activities','')
        if not re.fullmatch(r'[1-9][0-9]{0,9}(?:,[1-9][0-9]{0,9}){0,99}',value):
            raise EngagementError('活動清單格式無效。')
        counts=unread_by_activity(db,[int(item) for item in value.split(',')],user['id'])
        return {'unread':{aid:state['unread'] for aid,state in counts.items()}}
    match=re.fullmatch(r'/api/activities/(\d+)/chat(?:/(pin|state|read))?',path)
    if not match:
        return UNHANDLED
    a=activity(db,int(match[1]))
    member=user['id']
    host=a['host_id']==member
    if not eligible(db,a,member):
        raise EngagementError('活動主辦人與已加入的夥伴可以查看交流內容。',403)
    if method=='GET' and not match[2]:
        return messages(db,a['id'],q,member)
    if match[2]=='read' and method=='PATCH':
        return mark_read(db,a['id'],member,data.get('message_id'))
    if match[2]=='state' and method=='PATCH':
        preference=data.get('announcements_only')
        if type(preference) is not bool:
            raise EngagementError('請選擇有效的聊天室通知設定。')
        db.execute("""INSERT INTO activity_chat_state(activity_id,member_id,announcements_only) VALUES(?,?,?)
            ON CONFLICT(activity_id,member_id) DO UPDATE SET announcements_only=excluded.announcements_only""",
            (a['id'],member,int(preference)))
        return {'announcements_only':preference}
    if a['status']=='CANCELLED':
        raise EngagementError('活動已取消，交流內容可供查閱。',409)
    if match[2]=='pin' and method=='PATCH':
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
    arrival=data.get('arrival_status')
    if 'arrival_status' in data:
        if not isinstance(arrival,str) or arrival not in ARRIVAL_LABELS or kind!='chat':
            raise EngagementError('請選擇有效的集合回報。')
        body='集合回報：'+ARRIVAL_LABELS[arrival]
    else:
        body=text(data,'message',1200)
    key=data.get('request_id')
    if not isinstance(key,str) or not re.fullmatch(r'[0-9a-f-]{36}',key):
        raise EngagementError('請重新送出訊息。')
    previous=db.execute('SELECT id,body,kind,arrival_status FROM activity_messages WHERE activity_id=? AND member_id=? AND request_id=?',
                        (a['id'],member,key)).fetchone()
    if previous:
        if previous['body']!=body or previous['kind']!=kind:
            raise EngagementError('訊息內容已變更，請重新送出。',409)
        if arrival and previous['arrival_status']!=arrival:
            raise EngagementError('集合資訊已更新，請重新整理後再回報。',409)
        return {'ok':True,'id':previous['id']}
    if arrival:
        end=datetime.fromisoformat(a['end']) if a['end'] else None
        if end and end.tzinfo is None:
            end=end.replace(tzinfo=current.tzinfo)
        if a['status']=='COMPLETED' or not end or end<=current:
            raise EngagementError('這場活動目前無法回報集合狀態。',409)
    since=(current-timedelta(minutes=1)).isoformat(timespec='seconds')
    if db.execute('SELECT COUNT(*) FROM activity_messages WHERE member_id=? AND created>?',(member,since)).fetchone()[0]>=8:
        raise EngagementError('訊息送得太快，請稍候再試。',429)
    mid=db.execute("""INSERT INTO activity_messages(activity_id,member_id,kind,body,created,request_id,arrival_status)
        VALUES(?,?,?,?,?,?,?)""",(a['id'],member,kind,body,current.isoformat(timespec='seconds'),key,arrival)).lastrowid
    if kind=='announcement':
        for p in db.execute("SELECT member_id FROM participations WHERE activity_id=? AND status='ACTIVE' AND role<>'HOST'",(a['id'],)):
            if blocked(db,member,p['member_id']):continue
            notify(db,p['member_id'],a['id'],f'「{a["title"]}」有新公告：{body[:120]}',
                   f'announcement:{mid}:{p["member_id"]}',kind='activity')
    else:
        recipients=db.execute("""SELECT p.member_id FROM participations p
            LEFT JOIN activity_chat_state s ON s.activity_id=p.activity_id AND s.member_id=p.member_id
            WHERE p.activity_id=? AND p.status='ACTIVE' AND p.member_id<>? AND COALESCE(s.announcements_only,0)=0
            AND NOT EXISTS(SELECT 1 FROM notifications n WHERE n.member_id=p.member_id AND n.activity_id=p.activity_id
                AND n.read=0 AND n.event_key LIKE ?)""",(a['id'],member,'chat:%'))
        for p in recipients.fetchall():
            if not blocked(db,member,p['member_id']):
                notify(db,p['member_id'],a['id'],f'「{a["title"]}」有新聊天室訊息。',
                       f'chat:{mid}:{p["member_id"]}',kind='activity')
    return {'ok':True,'id':mid}
