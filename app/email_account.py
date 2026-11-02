"""Authenticated email verification/change requests and single-use confirmations."""
import hashlib
import session_manager
import auth_guard
import re
import secrets
import time
import recovery

TTL=1800
INVALID='這個信箱確認連結已失效或無法使用，請登入後重新申請。'


def address(value):
    if not isinstance(value,str) or len(value)>200 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',value.strip()):
        raise recovery.RecoveryError('請輸入有效的電子郵件')
    return value.strip().lower()


def masked(value):
    name,domain=value.split('@',1)
    return name[:1]+'***@'+domain


def status(db,user,cfg):
    pending=db.execute("SELECT target_email,expires FROM email_tokens WHERE member_id=? AND purpose='change' AND original_email=? AND expires>?",(user['id'],user['email'],time.time())).fetchone()
    return {'email':user['email'],'verified_at':user['email_verified_at'],
            'pending':dict(pending) if pending else None,'mail_mode':cfg['mode'],'mail_available':cfg['available']}


def verify_password(db,user,value,password_matches):
    if not isinstance(value,str) or not value.strip() or len(value)>128:raise recovery.RecoveryError('請輸入目前密碼')
    clock=time.time();attempt=db.execute('SELECT * FROM password_attempts WHERE member_id=?',(user['id'],)).fetchone()
    active=attempt and clock-attempt['window_started']<900
    if active and attempt['failures']>=5:raise recovery.RecoveryError('目前密碼錯誤次數過多，請稍後再試（最長 15 分鐘）。',429)
    if not password_matches(value,user['password']):
        count=attempt['failures']+1 if active else 1
        db.execute('INSERT OR REPLACE INTO password_attempts VALUES(?,?,?)',(user['id'],count,attempt['window_started'] if active else clock))
        db.commit()
        raise recovery.RecoveryError('目前密碼錯誤，請重新輸入' if count<5 else '目前密碼錯誤次數過多，請稍後再試（最長 15 分鐘）。',400 if count<5 else 429)


def throttle(db,user,purpose,ip):
    clock=time.time();key=f'email-{purpose}:member:{user["id"]}'
    previous=db.execute('SELECT last_request FROM password_reset_limits WHERE bucket=?',(key,)).fetchone()
    if previous and clock-previous['last_request']<60:raise recovery.RecoveryError('請稍候 60 秒再寄送確認信。',429)
    if recovery.limited(db,'email-'+purpose+':ip:'+hashlib.sha256(ip.encode()).hexdigest(),20,clock) or recovery.limited(db,key,5,clock):
        db.commit()
        raise recovery.RecoveryError('寄送次數較多，請稍後再試。',429)


def issue(db,user,data,purpose,ip,cfg,directory,password_matches):
    if not cfg['available']:raise recovery.RecoveryError('郵件服務尚未啟用，請稍後再試或聯絡管理員。',503)
    target=user['email']
    if purpose=='change':
        target=address(data.get('new_email'))
        if target!=address(data.get('confirm_email')):raise recovery.RecoveryError('兩次輸入的新信箱不一致')
        verify_password(db,user,data.get('current_password'),password_matches)
        if target==user['email'].lower():raise recovery.RecoveryError('新信箱須與目前信箱不同')
        if db.execute('SELECT 1 FROM members WHERE email=?',(target,)).fetchone():raise recovery.RecoveryError('此信箱目前無法使用，請選擇其他信箱。',409)
    elif user['email_verified_at']:
        return recovery.Requested(None,{'ok':True,'message':'目前信箱已完成驗證。'})
    throttle(db,user,purpose,ip)
    clock=time.time();token=secrets.token_urlsafe(32)
    db.execute('DELETE FROM email_tokens WHERE expires<=? OR (member_id=? AND purpose=?)',(clock,user['id'],purpose))
    db.execute('INSERT INTO email_tokens VALUES(?,?,?,?,?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),user['id'],purpose,target,user['email'],clock,clock+TTL))
    fragment='verify-email' if purpose=='verify' else 'confirm-email-change'
    url=cfg['base']+'/#'+fragment+'='+token
    subject='JoinNow｜驗證你的電子郵件' if purpose=='verify' else 'JoinNow｜確認新的登入信箱'
    body=('請確認這個信箱屬於你。' if purpose=='verify' else '你正在變更 JoinNow 的登入信箱。確認後將改用這個新信箱登入，所有舊登入會失效。')
    body+='\n\n請在 30 分鐘內開啟以下連結，並按下頁面的確認按鈕：\n'+url+'\n\n連結只能使用一次。如果不是你提出申請，請忽略這封信。JoinNow 不會要求你回覆密碼。\n'
    return recovery.Requested(recovery.MailJob(target,url,cfg['mode'],directory,subject,body),{'ok':True,'message':'確認信已交由郵件服務處理，請查看收件匣與垃圾郵件。'})


def lookup(db,data):
    token=data.get('token');purpose=data.get('purpose')
    if not isinstance(token,str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}',token) or purpose not in ('verify','change'):
        raise recovery.RecoveryError(INVALID)
    row=db.execute('SELECT t.*,m.email current_email FROM email_tokens t JOIN members m ON m.id=t.member_id WHERE t.digest=? AND t.purpose=? AND t.expires>?',(hashlib.sha256(token.encode()).hexdigest(),purpose,time.time())).fetchone()
    if not row or row['current_email']!=row['original_email']:raise recovery.RecoveryError(INVALID)
    return row


def confirm(db,data,cfg,directory,stamp):
    row=lookup(db,data)
    if row['purpose']=='verify':
        db.execute('UPDATE members SET email_verified_at=? WHERE id=?',(stamp(),row['member_id']))
        db.execute("DELETE FROM email_tokens WHERE member_id=? AND purpose='verify'",(row['member_id'],))
        return recovery.Requested(None,{'ok':True,'purpose':'verify'})
    # Availability is checked again under BEGIN IMMEDIATE: another account may claim it after issuance.
    if db.execute('SELECT 1 FROM members WHERE email=?',(row['target_email'],)).fetchone():
        raise recovery.RecoveryError('此信箱目前無法使用，請登入原帳號並重新申請。',409)
    db.execute('UPDATE members SET email=?,email_verified_at=? WHERE id=?',(row['target_email'],stamp(),row['member_id']))
    auth_guard.clear_identity(db,row['original_email'])
    auth_guard.clear_identity(db,row['target_email'])
    session_manager.terminate(db,row['member_id'],'email_changed')
    for table in ('password_reset_tokens','password_attempts','email_tokens'):
        db.execute(f'DELETE FROM {table} WHERE member_id=?',(row['member_id'],))
    job=None
    if cfg['available']:
        job=recovery.MailJob(row['original_email'],'',cfg['mode'],directory,'JoinNow｜登入信箱已變更',
            '你的 JoinNow 登入信箱已變更為 '+row['target_email']+'。\n\n所有舊登入已登出，舊重設連結也已失效。若非你本人操作，請聯絡網站管理員。\n這封信不含恢復帳號的連結，請勿回覆密碼。\n')
    return recovery.Requested(job,{'ok':True,'purpose':'change'},True)
