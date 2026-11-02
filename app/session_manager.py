"""Private successful sign-in history and session revocation; no bearer hashes in responses."""
import hashlib
import ipaddress
import secrets
import time

RETENTION=90*86400

class SessionError(Exception):
    def __init__(self,message,status=400):self.message,self.status=message,status

def digest(token):return hashlib.sha256(token.encode()).hexdigest()

def client_info(agent,ip):
    agent=agent[:1000]
    browser=next((label for marker,label in [('Edg/','Edge'),('EdgA/','Edge'),('EdgiOS/','Edge'),('Firefox/','Firefox'),('FxiOS/','Firefox'),('Chrome/','Chrome'),('CriOS/','Chrome'),('Safari/','Safari')] if marker in agent),'未知瀏覽器')
    system=next((label for marker,label in [('Android','Android'),('iPad','iPadOS'),('iPhone','iOS'),('Windows','Windows'),('Macintosh','macOS'),('Mac OS X','macOS'),('Linux','Linux')] if marker in agent),'未知系統')
    device='平板' if 'iPad' in agent or 'Tablet' in agent else '手機' if 'Mobile' in agent or 'iPhone' in agent or 'Android' in agent else '電腦' if system!='未知系統' else '未知裝置'
    try:
        address=ipaddress.ip_address(ip)
        network='本機連線' if address.is_loopback else '.'.join(ip.split('.')[:2])+'.*.*' if address.version==4 else str(ipaddress.ip_network(str(address)+'/48',strict=False))
    except ValueError:network='未記錄'
    return browser,system,device,network

def initialize(db):
    clock=time.time()
    # Old rows have no reliable creation/device evidence. Preserve them without inventing it.
    for row in db.execute('SELECT token,member_id,expires FROM sessions'):
        db.execute('INSERT OR IGNORE INTO session_records(public_id,token_digest,member_id,expires,browser,system,device,network,source) VALUES(?,?,?,?,?,?,?,?,?)',
                   (secrets.token_urlsafe(16),row['token'],row['member_id'],row['expires'],'未記錄','未記錄','較早的登入','未記錄','legacy'))
    db.execute('DELETE FROM session_records WHERE COALESCE(ended_at,expires)<?',(clock-RETENTION,))

def create(db,member_id,token,expires,agent,ip,source='login'):
    clock=time.time();hashed=digest(token);browser,system,device,network=client_info(agent,ip)
    db.execute('INSERT INTO sessions(token,member_id,expires) VALUES(?,?,?)',(hashed,member_id,expires))
    db.execute('INSERT INTO session_records(public_id,token_digest,member_id,created,last_seen,expires,browser,system,device,network,source) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
               (secrets.token_urlsafe(16),hashed,member_id,clock,clock,expires,browser,system,device,network,source))
    db.execute('DELETE FROM session_records WHERE COALESCE(ended_at,expires)<?',(clock-RETENTION,))

def observe(db,token):
    clock=time.time()
    db.execute('UPDATE session_records SET last_seen=? WHERE token_digest=? AND ended_at IS NULL AND (last_seen IS NULL OR last_seen<?)',(clock,digest(token),clock-60))

def terminate(db,member_id,reason,token_digest=None,exclude=None,active_only=False):
    clock=time.time();clause='member_id=?';params=[member_id]
    if token_digest is not None:clause+=' AND token=?';params.append(token_digest)
    if exclude is not None:clause+=' AND token<>?';params.append(exclude)
    if active_only:clause+=' AND expires>?';params.append(clock)
    count=db.execute('SELECT COUNT(*) FROM sessions WHERE '+clause,params).fetchone()[0]
    db.execute('UPDATE session_records SET ended_at=CASE WHEN expires<=? THEN expires ELSE ? END,end_reason=CASE WHEN expires<=? THEN \'expired\' ELSE ? END WHERE ended_at IS NULL AND token_digest IN (SELECT token FROM sessions WHERE '+clause+')',[clock,clock,clock,reason]+params)
    db.execute('DELETE FROM sessions WHERE '+clause,params)
    return count

def public(row,current):
    active=bool(row['valid'])
    reason=row['end_reason'] or ('expired' if row['expires']<=time.time() else 'revoked')
    ended=None if active else row['ended_at'] if row['ended_at'] is not None else row['expires'] if row['expires']<=time.time() else None
    return {'id':row['public_id'],'current':active and row['token_digest']==current,'active':active,
            **{key:row[key] for key in ('created','last_seen','expires','browser','system','device','network','source')},
            'ended_at':ended,
            'end_reason':None if active else reason}

def listing(db,user,token,query):
    view=query.get('view','active');before=query.get('before','')
    if view not in ('active','history') or before and (not before.isdigit() or int(before)<1):
        raise SessionError('登入紀錄篩選或游標無效')
    clock=time.time();current=digest(token)
    select='SELECT r.*,CASE WHEN s.token IS NOT NULL AND s.expires>? THEN 1 ELSE 0 END valid FROM session_records r LEFT JOIN sessions s ON s.token=r.token_digest'
    me=db.execute(select+' WHERE r.member_id=? AND r.token_digest=?',(clock,user['id'],current)).fetchone()
    active=db.execute('SELECT COUNT(*) FROM sessions WHERE member_id=? AND expires>?',(user['id'],clock)).fetchone()[0]
    history=db.execute('SELECT COUNT(*) FROM session_records r LEFT JOIN sessions s ON s.token=r.token_digest WHERE r.member_id=? AND (s.token IS NULL OR s.expires<=?)',(user['id'],clock)).fetchone()[0]
    clause=' WHERE r.member_id=?';params=[clock,user['id']]
    if view=='active':clause+=' AND s.token IS NOT NULL AND s.expires>? AND r.token_digest<>?';params.extend([clock,current])
    else:clause+=' AND (s.token IS NULL OR s.expires<=?)';params.append(clock)
    if before:clause+=' AND r.id<?';params.append(int(before))
    rows=db.execute(select+clause+' ORDER BY r.id DESC LIMIT 21',params).fetchall()
    page=rows[:20]
    return {'current':public(me,current) if me else None,'items':[public(row,current) for row in page],
            'summary':{'active':active,'others':max(0,active-1),'history':history},
            'has_more':len(rows)>20,'next_cursor':page[-1]['id'] if len(rows)>20 else None}

def revoke(db,user,token,public_id,password,verify_password,password_matches):
    current=digest(token)
    if public_id:
        record=db.execute('SELECT r.token_digest,s.expires FROM session_records r JOIN sessions s ON s.token=r.token_digest WHERE r.public_id=? AND r.member_id=? AND s.expires>?',(public_id,user['id'],time.time())).fetchone()
        if not record:raise SessionError('找不到這筆有效登入，可能已登出。',404)
        if record['token_digest']==current:raise SessionError('這是目前登入，請使用右上角的登出功能。',409)
    verify_password(db,user,password,password_matches)
    count=terminate(db,user['id'],'remote_logout',token_digest=record['token_digest'] if public_id else None,exclude=None if public_id else current,active_only=True)
    return {'ok':True,'revoked':count}
