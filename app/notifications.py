"""Persistent inbox and idempotent in-app reminders; no external delivery."""
import json
from datetime import datetime, timedelta, timezone

TZ=timezone(timedelta(hours=8))
DEFAULTS={'start_reminders':True,'lead_minutes':120,'recruitment_reminders':True}
KINDS=('application','activity','reminder','general')


def dt(value):
    result=datetime.fromisoformat(value)
    return result.replace(tzinfo=TZ) if result.tzinfo is None else result.astimezone(TZ)


def settings(db, member_id):
    row=db.execute('SELECT settings FROM notification_settings WHERE member_id=?',(member_id,)).fetchone()
    return DEFAULTS | (json.loads(row['settings']) if row else {})


def save_settings(db, member_id, data):
    if set(data)!=set(DEFAULTS) or any(type(data[k]) is not bool for k in ('start_reminders','recruitment_reminders')) or type(data['lead_minutes']) is not int or data['lead_minutes'] not in (30,60,120,1440):
        raise ValueError('提醒設定格式無效')
    db.execute('INSERT INTO notification_settings VALUES(?,?) ON CONFLICT(member_id) DO UPDATE SET settings=excluded.settings',(member_id,json.dumps(data)))
    return data


def summary(db, member_id):
    row=db.execute('SELECT COUNT(*) total,COALESCE(SUM(CASE WHEN read=0 THEN 1 ELSE 0 END),0) unread,COALESCE(MAX(id),0) latest_id FROM notifications WHERE member_id=?',(member_id,)).fetchone()
    return dict(row)


def integer(value, minimum=0, maximum=2147483647):
    if isinstance(value,bool) or not str(value).isdigit() or not minimum<=int(value)<=maximum:
        raise ValueError('通知查詢參數無效')
    return int(value)


def feed(db, member_id, query, current):
    kind=query.get('kind','all'); read=query.get('read','all')
    if kind not in (*KINDS,'all') or read not in ('all','unread'):
        raise ValueError('通知篩選無效')
    limit=integer(query.get('limit',20),1,50)
    args=[member_id]; clauses=['n.member_id=?']
    if kind!='all': clauses.append('n.kind=?'); args.append(kind)
    if read=='unread': clauses.append('n.read=0')
    if query.get('before'):
        clauses.append('n.id<?');args.append(integer(query['before'],1))
    rows=db.execute("SELECT n.*,a.title activity_title,a.start activity_start,a.deadline,a.capacity,CASE WHEN a.cancelled_at IS NOT NULL THEN 'CANCELLED' ELSE a.status END activity_status,a.location,a.host_id FROM notifications n JOIN activities a ON a.id=n.activity_id WHERE "+ ' AND '.join(clauses)+' ORDER BY n.id DESC LIMIT ?',args+[limit+1]).fetchall()
    items=[]
    for r in rows[:limit]:
        n=dict(r)
        active=db.execute("SELECT 1 FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'",(n['activity_id'],member_id)).fetchone()
        n['outdated']=n['kind']=='reminder' and (n['activity_status'] in ('COMPLETED','CANCELLED') or not n['activity_start'] or dt(n['activity_start'])<=current or not active or bool(n['scheduled_for'] and n['scheduled_for']!=n['activity_start']))
        if n['kind']=='reminder' and (n['event_key'] or '').startswith('short:'):
            count=db.execute("SELECT COUNT(*) FROM participations WHERE activity_id=? AND status='ACTIVE'",(n['activity_id'],)).fetchone()[0]
            n['outdated']=n['outdated'] or n['activity_status']!='OPEN' or count>=n['capacity'] or dt(n['deadline'])<=current or n['event_key']!=f'short:{n["activity_id"]}:{n["deadline"]}'
        items.append(n)
    upcoming=[dict(r) for r in db.execute("SELECT a.id,a.title,a.start,a.location,a.host_id,p.role,CASE WHEN a.host_id=? THEN (SELECT COUNT(*) FROM applications j WHERE j.activity_id=a.id AND j.status='PENDING') ELSE 0 END pending FROM activities a JOIN participations p ON p.activity_id=a.id WHERE p.member_id=? AND p.status='ACTIVE' AND a.status!='COMPLETED' AND a.cancelled_at IS NULL AND a.start>? AND a.start<=? ORDER BY a.start LIMIT 3",(member_id,member_id,current.isoformat(),(current+timedelta(days=7)).isoformat()))]
    return {'notifications':items,'summary':summary(db,member_id),'upcoming':upcoming,
            'next_cursor':items[-1]['id'] if len(rows)>limit else None,'settings':settings(db,member_id)}


def generate_reminders(db,current,activity,notify):
    # The caller holds a write transaction: concurrent ticks cannot race a leave/review.
    start_window=(current+timedelta(days=1)).isoformat(timespec='seconds')
    deadline_window=(current+timedelta(hours=2)).isoformat(timespec='seconds')
    clock=current.isoformat(timespec='seconds')
    rows=db.execute("""SELECT id FROM activities WHERE status!='COMPLETED' AND cancelled_at IS NULL
        AND start>? AND (start<=? OR (status='OPEN' AND deadline>? AND deadline<=?))""",
        (clock,start_window,clock,deadline_window)).fetchall()
    for row in rows:
        a=activity(db,row['id']); seconds=(dt(a['start'])-current).total_seconds()
        if seconds<=0: continue
        for p in db.execute("SELECT id,member_id FROM participations WHERE activity_id=? AND status='ACTIVE'",(a['id'],)).fetchall():
            prefs=settings(db,p['member_id']); minutes=prefs['lead_minutes']
            if prefs['start_reminders'] and seconds<=minutes*60:
                label={30:'30 分鐘',60:'一小時',120:'兩小時',1440:'24 小時'}[minutes]
                notify(db,p['member_id'],a['id'],f'「{a["title"]}」將於{label}內開始，請確認集合資訊。',
                       f'start:{a["id"]}:{p["member_id"]}:{a["start"]}:{p["id"]}',kind='reminder',scheduled_for=a['start'])
        prefs=settings(db,a['host_id'])
        deadline_seconds=(dt(a['deadline'])-current).total_seconds()
        if a['status']=='OPEN' and a['remaining']>0 and 0<deadline_seconds<=7200 and prefs['recruitment_reminders']:
            pending=db.execute("SELECT COUNT(*) FROM applications WHERE activity_id=? AND status='PENDING'",(a['id'],)).fetchone()[0]
            message=f'「{a["title"]}」兩小時內截止，還缺 {a["remaining"]} 人。'+(f'有 {pending} 筆申請等待審核。' if pending else '')
            notify(db,a['host_id'],a['id'],message,f'short:{a["id"]}:{a["deadline"]}',kind='reminder',scheduled_for=a['start'])
