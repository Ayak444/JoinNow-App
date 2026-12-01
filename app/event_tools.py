"""Private short-lived check-in tickets and explicit independent series occurrences."""
from datetime import datetime,timedelta
import hashlib,json,re,secrets,time
import auth_guard
from composition import ACTIVITY_CARD_DEFAULTS, activity_card_defaults
from engagement import EngagementError

UNHANDLED=object()
ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'


def window(a,current):
    if not a['start'] or a['status']=='CANCELLED':
        return None,None,False
    start=datetime.fromisoformat(a['start'])-timedelta(hours=1)
    end=datetime.fromisoformat(a['end'])+timedelta(hours=24)
    return start,end,start<=current<=end


def svg_code(value):
    import qrcode
    qr=qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M,border=4,box_size=1)
    qr.add_data(value);qr.make(fit=True);matrix=qr.get_matrix();size=len(matrix)
    path=''.join(f'M{x} {y}h1v1h-1z' for y,row in enumerate(matrix) for x,black in enumerate(row) if black)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" shape-rendering="crispEdges" role="img" aria-label="私人報到碼"><rect width="{size}" height="{size}" fill="white"/><path d="{path}" fill="#102e26"/></svg>'


def reserve(db,key,limit):
    clock=time.time();previous=auth_guard.row(db,key,60,clock)
    if previous and previous['attempts']>=limit:raise EngagementError('報到操作較頻繁，請稍候一分鐘再試',429)
    auth_guard.increment(db,key,60,clock)
    db.commit();db.execute('BEGIN IMMEDIATE')


def normalize_code(value,aid):
    if not isinstance(value,str) or len(value)>160:raise EngagementError('請掃描報到碼，或輸入 12 碼短碼')
    value=value.strip().upper()
    match=re.fullmatch(r'JOINNOW:CHECKIN:(\d+):([A-Z2-9]{12})',value)
    if match:
        if int(match[1])!=aid:raise EngagementError('這是其他場次的報到碼，請確認目前活動',409)
        return match[2]
    value=re.sub(r'[\s-]','',value)
    if not re.fullmatch(r'[A-Z2-9]{12}',value):raise EngagementError('報到碼格式不正確，請重新掃描或輸入短碼')
    return value


def ticket_person(db,a,code,current):
    start,end,available=window(a,current)
    if not available:raise EngagementError('目前不在 QR 報到時間內；開始前一小時至結束後 24 小時開放',409)
    token=normalize_code(code,a['id']);digest=hashlib.sha256(token.encode()).hexdigest()
    row=db.execute("SELECT t.*,p.member_id,p.role,p.status participation_status,m.name FROM checkin_tickets t JOIN participations p ON p.id=t.participation_id JOIN members m ON m.id=p.member_id WHERE t.digest=? AND p.activity_id=?",(digest,a['id'])).fetchone()
    if not row or row['expires']<=current.timestamp() or row['participation_status']!='ACTIVE':raise EngagementError('報到碼已失效或成員已退出，請對方更新報到碼',409)
    attendance=db.execute('SELECT status FROM attendance WHERE participation_id=?',(row['participation_id'],)).fetchone()
    return row,bool(attendance and attendance['status']=='PRESENT')


def decorate(db,a,user,current):
    begin,end,available=window(a,current)
    a['checkin']={'opens_at':begin.isoformat(timespec='seconds') if begin else None,'closes_at':end.isoformat(timespec='seconds') if end else None,'available':available}
    occurrence=db.execute('SELECT s.*,o.position FROM series_occurrences o JOIN activity_series s ON s.id=o.series_id WHERE o.activity_id=?',(a['id'],)).fetchone()
    a['series']=None
    if not occurrence:return
    rows=db.execute("SELECT a.id,a.title,a.start,a.end,a.location,a.status,a.cancelled_at,o.position,(SELECT COUNT(*) FROM participations p WHERE p.activity_id=a.id AND p.status='ACTIVE') confirmed,a.capacity FROM series_occurrences o JOIN activities a ON a.id=o.activity_id WHERE o.series_id=? ORDER BY o.position",(occurrence['id'],)).fetchall()
    events=[]
    for row in rows:
        item=dict(row);item['status']='CANCELLED' if item['cancelled_at'] else item['status'];item['my_status']=None
        if user:
            if db.execute("SELECT 1 FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'",(row['id'],user['id'])).fetchone():item['my_status']='已加入'
            elif db.execute("SELECT 1 FROM applications WHERE activity_id=? AND member_id=? AND status='PENDING'",(row['id'],user['id'])).fetchone():item['my_status']='申請待審'
            elif db.execute("SELECT 1 FROM waitlist_entries WHERE activity_id=? AND member_id=? AND status IN ('WAITING','APPROVED','OFFERED')",(row['id'],user['id'])).fetchone():item['my_status']='候補中'
        events.append(item)
    a['series']={'id':occurrence['id'],'title':occurrence['title'],'position':occurrence['position'],'interval_weeks':occurrence['interval_weeks'],'count':occurrence['count'],'events':events}


def create_series(db,user,data,current,activity,validate,publish,notify):
    spec=data.get('series')
    if not isinstance(spec,dict) or type(spec.get('count')) is not int or not 2<=spec['count']<=12 or type(spec.get('interval_weeks')) is not int or spec['interval_weeks'] not in (1,2,4):raise EngagementError('系列須為 2～12 場，間隔每週、每兩週或每四週')
    key=data.get('request_id')
    if not isinstance(key,str) or not re.fullmatch(r'[a-fA-F0-9-]{32,36}',key):raise EngagementError('發布識別碼無效，請重新開啟表單')
    if data.get('copy_source') is not None:
        if type(data['copy_source']) is not int or data.get('copy_confirmed') is not True:raise EngagementError('請重新確認複製活動的日期、地點與名額')
        source=activity(db,data['copy_source'])
        if source['host_id']!=user['id']:raise EngagementError('只能複製自己發起的活動',403)
        data=activity_card_defaults(source)|data
    fields=validate(data)
    if not fields['start']:raise EngagementError('系列活動須先設定固定時間')
    start,end,deadline=(datetime.fromisoformat(fields[k]) for k in ('start','end','deadline'))
    delta=timedelta(weeks=spec['interval_weeks'])
    if end-start>delta:raise EngagementError('單場時間超過場次間隔，請縮短活動或增加間隔')
    fingerprint_fields={key:value for key,value in fields.items()
                        if key not in ACTIVITY_CARD_DEFAULTS or value!=ACTIVITY_CARD_DEFAULTS[key]}
    fingerprint=hashlib.sha256(json.dumps({'fields':fingerprint_fields,'series':spec,'copy_source':data.get('copy_source')},sort_keys=True,ensure_ascii=False).encode()).hexdigest()
    existing=db.execute('SELECT * FROM activity_series WHERE host_id=? AND request_key=?',(user['id'],key)).fetchone()
    if existing:
        if existing['fingerprint']!=fingerprint:raise EngagementError('這次發布內容已變更，請重新確認後再送出',409)
        first=db.execute('SELECT activity_id FROM series_occurrences WHERE series_id=? ORDER BY position LIMIT 1',(existing['id'],)).fetchone()
        return activity(db,first['activity_id'])|{'series_id':existing['id'],'series_count':existing['count'],'replayed':True}
    sid=db.execute('INSERT INTO activity_series(host_id,title,interval_weeks,count,created,request_key,fingerprint) VALUES(?,?,?,?,?,?,?)',(user['id'],fields['title'],spec['interval_weeks'],spec['count'],current.isoformat(timespec='seconds'),key,fingerprint)).lastrowid
    first=None
    for index in range(spec['count']):
        event=dict(fields)
        for k,value in zip(('start','end','deadline'),(start,end,deadline)):event[k]=(value+delta*index).isoformat(timespec='seconds')
        result=publish(db,user,event,False);first=first or result
        db.execute('INSERT INTO series_occurrences(activity_id,series_id,position) VALUES(?,?,?)',(result['id'],sid,index+1))
    for follower in db.execute('SELECT member_id FROM category_follows WHERE category=? AND member_id<>?',(fields['category'],user['id'])).fetchall():
        notify(db,follower['member_id'],first['id'],f'你追蹤的「{fields["category"]}」有新系列：{fields["title"]}，共 {spec["count"]} 場，可逐場查看與申請。',event_key=f'series-follow:{sid}:{follower["member_id"]}',kind='activity')
    return first|{'series_id':sid,'series_count':spec['count']}


def route(db,path,method,data,user,current,activity,notify,validate,publish):
    match=re.fullmatch(r'/api/activities/(\d+)/(ticket|checkin/preview|checkin/confirm|copy)',path)
    if path=='/api/activity-series' and method=='POST':return create_series(db,user,data,current,activity,validate,publish,notify)
    if not match:return UNHANDLED
    if method!='POST':raise EngagementError('不支援此操作',405)
    aid,action=int(match[1]),match[2];a=activity(db,aid)
    if action=='copy':
        if a['host_id']!=user['id']:raise EngagementError('只能複製自己發起的活動',403)
        if data.get('copy_confirmed') is not True:raise EngagementError('請重新確認新活動的日期、地點與名額')
        return publish(db,user,validate(activity_card_defaults(a)|data))
    if action=='ticket':
        person=db.execute("SELECT * FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'",(aid,user['id'])).fetchone()
        if not person:raise EngagementError('只有仍在活動中的已核准成員可取得報到碼',403)
        begin,end,available=window(a,current)
        if not available:raise EngagementError('報到尚未開放或已結束，請確認活動時間',409)
        present=db.execute("SELECT 1 FROM attendance WHERE participation_id=? AND status='PRESENT'",(person['id'],)).fetchone()
        if present:raise EngagementError('你已完成報到，不需要再次產生報到碼',409)
        reserve(db,'qr-ticket:'+str(person['id']),10)
        # Admission persists its counter and reacquires the shared write lock.
        # Recheck mutable membership/time/attendance after that transaction boundary.
        a=activity(db,aid)
        person=db.execute("SELECT * FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'",(aid,user['id'])).fetchone()
        begin,end,available=window(a,current)
        if not person or not available:raise EngagementError('參與狀態或報到時間已變更，請重新整理',409)
        if db.execute("SELECT 1 FROM attendance WHERE participation_id=? AND status='PRESENT'",(person['id'],)).fetchone():raise EngagementError('你已完成報到，不需要再次產生報到碼',409)
        code=''.join(secrets.choice(ALPHABET) for _ in range(12));expires=min(current+timedelta(minutes=15),end)
        db.execute('DELETE FROM checkin_tickets WHERE participation_id=?',(person['id'],))
        db.execute('INSERT INTO checkin_tickets(participation_id,digest,created,expires) VALUES(?,?,?,?)',(person['id'],hashlib.sha256(code.encode()).hexdigest(),current.timestamp(),expires.timestamp()))
        return {'code':code,'svg':svg_code(f'JOINNOW:CHECKIN:{aid}:{code}'),'expires_at':expires.isoformat(timespec='seconds'),'name':user['name'],'title':a['title'],'activity_id':aid}
    if a['host_id']!=user['id']:raise EngagementError('只有活動發起人可以掃描或確認報到',403)
    reserve(db,'qr-checkin:'+str(user['id'])+':'+str(aid),120)
    a=activity(db,aid)
    person,present=ticket_person(db,a,data.get('code'),current)
    if action=='checkin/confirm' and not present:
        db.execute('DELETE FROM attendance WHERE participation_id=?',(person['participation_id'],))
        db.execute("INSERT INTO attendance(participation_id,status,updated,updated_by,source) VALUES(?,'PRESENT',?,?,'QR')",(person['participation_id'],current.isoformat(timespec='seconds'),user['id']))
        db.execute('UPDATE checkin_tickets SET used_at=? WHERE participation_id=?',(current.timestamp(),person['participation_id']))
        if person['member_id']!=user['id']:notify(db,person['member_id'],aid,f'「{a["title"]}」已完成 QR 報到，祝你們有個好相約。',kind='activity')
    return {'ok':True,'name':person['name'],'title':a['title'],'activity_id':aid,'already_checked_in':present,'checked_in':action=='checkin/confirm' or present}
