"""Password recovery delivery. Raw tokens only exist in mail, never in API responses."""
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from email.message import EmailMessage
from email.utils import formatdate,make_msgid,parseaddr
import hashlib
import json
import urllib.request
import session_manager
import auth_guard
import ipaddress
import logging
import os
from pathlib import Path
import re
import secrets
import smtplib
import ssl
import time
from urllib.parse import urlsplit

TTL=1800
MESSAGE='如果此信箱已註冊，我們會寄出一封 30 分鐘內有效的密碼重設信。請查看收件匣與垃圾郵件。'
INVALID='這個重設連結已失效或無法使用，請重新申請。'
POOL=ThreadPoolExecutor(max_workers=2,thread_name_prefix='reset-mail')


class RecoveryError(Exception):
    def __init__(self,message,status=400):self.message,self.status=message,status


def loopback(address):
    try:return ipaddress.ip_address(address).is_loopback
    except ValueError:return False


def configuration(local_base,local_allowed):
    mode=os.environ.get('JOINNOW_MAIL_MODE','disabled')
    public=os.environ.get('JOINNOW_PUBLIC_URL','').rstrip('/')
    parts=urlsplit(public)
    valid_base=parts.scheme=='https' and bool(parts.hostname) and not(parts.username or parts.password or parts.query or parts.fragment or parts.path)
    try:valid_port=1<=int(os.environ.get('JOINNOW_SMTP_PORT','587'))<=65535
    except ValueError:valid_port=False
    smtp=bool(os.environ.get('JOINNOW_SMTP_HOST') and os.environ.get('JOINNOW_MAIL_FROM') and valid_base and valid_port and os.environ.get('JOINNOW_SMTP_TLS','starttls') in ('starttls','ssl'))
    if mode=='brevo' and os.environ.get('BREVO_API_KEY','').strip() and os.environ.get('JOINNOW_MAIL_FROM','').strip() and valid_base:return {'mode':'brevo','available':True,'base':public}
    if mode=='smtp' and smtp:return {'mode':'smtp','available':True,'base':public}
    if mode=='local' and local_allowed:return {'mode':'local','available':True,'base':local_base}
    return {'mode':'disabled','available':False,'base':''}


@dataclass(frozen=True)
class MailJob:
    recipient:str
    url:str
    mode:str
    directory:Path
    subject:str=''
    body:str=''
    job_id:str=''
    database:str=''


@dataclass(frozen=True)
class Requested:
    job:MailJob|None
    response:dict|None=None
    clear_session:bool=False


def limited(db,key,maximum,clock):
    row=db.execute('SELECT * FROM password_reset_limits WHERE bucket=?',(key,)).fetchone()
    if row and clock-row['window_started']<3600:
        if row['attempts']>=maximum:return True
        db.execute('UPDATE password_reset_limits SET attempts=attempts+1,last_request=? WHERE bucket=?',(clock,key))
    else:
        db.execute('INSERT OR REPLACE INTO password_reset_limits VALUES(?,?,?,?)',(key,1,clock,clock))
    return False


def request(db,data,ip,cfg,directory):
    email=data.get('email')
    if not isinstance(email,str) or len(email)>200 or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email.strip()):
        raise RecoveryError('請輸入有效的電子郵件')
    if not cfg['available']:raise RecoveryError('重設郵件服務尚未啟用，請稍後再試或聯絡管理員。',503)
    clock=time.time();email=email.strip().lower()
    db.execute('DELETE FROM password_reset_tokens WHERE expires<=?',(clock,))
    db.execute('DELETE FROM password_reset_limits WHERE window_started<=?',(clock-3600,))
    key='email:'+hashlib.sha256(email.encode()).hexdigest()
    previous=db.execute('SELECT last_request FROM password_reset_limits WHERE bucket=?',(key,)).fetchone()
    ip_limit=limited(db,'ip:'+hashlib.sha256(ip.encode()).hexdigest(),20,clock)
    if ip_limit or previous and clock-previous['last_request']<60:return Requested(None)
    if limited(db,key,5,clock):return Requested(None)
    user=db.execute('SELECT id FROM members WHERE email=?',(email,)).fetchone()
    if not user:return Requested(None)
    token=secrets.token_urlsafe(32)
    db.execute('INSERT INTO password_reset_tokens VALUES(?,?,?,?)',(hashlib.sha256(token.encode()).hexdigest(),user['id'],clock,clock+TTL))
    return Requested(MailJob(email,cfg['base']+'/#reset-password='+token,cfg['mode'],directory))


def lookup(db,token):
    if not isinstance(token,str) or not re.fullmatch(r'[A-Za-z0-9_-]{43}',token):raise RecoveryError(INVALID)
    record=db.execute('SELECT r.*,m.password,m.email FROM password_reset_tokens r JOIN members m ON m.id=r.member_id WHERE r.digest=? AND r.expires>?',(hashlib.sha256(token.encode()).hexdigest(),time.time())).fetchone()
    if not record:raise RecoveryError(INVALID)
    return record


def reset(db,data,password_hash,password_matches,stamp):
    row=lookup(db,data.get('token'))
    password=data.get('new_password')
    if not isinstance(password,str) or not password.strip() or not 8<=len(password)<=128:
        raise RecoveryError('新密碼須為 8～128 個字元')
    if password!=data.get('confirm_password'):raise RecoveryError('兩次輸入的新密碼不一致')
    if password_matches(password,row['password']):raise RecoveryError('請設定一組與原密碼不同的新密碼')
    db.execute('UPDATE members SET password=?,password_changed_at=? WHERE id=?',(password_hash(password),stamp(),row['member_id']))
    auth_guard.clear_identity(db,row['email'])
    session_manager.terminate(db,row['member_id'],'password_reset')
    db.execute('DELETE FROM password_attempts WHERE member_id=?',(row['member_id'],))
    db.execute('DELETE FROM password_reset_tokens WHERE member_id=?',(row['member_id'],))
    db.execute('DELETE FROM email_tokens WHERE member_id=?',(row['member_id'],))
    return {'ok':True}


def deliver(job):
    message=EmailMessage()
    message['From']=os.environ.get('JOINNOW_MAIL_FROM','JoinNow <no-reply@joinnow.local>')
    message['Date']=formatdate(usegmt=True)
    sender_domain=parseaddr(message['From'])[1].rpartition('@')[2] or 'joinnow.local'
    message['Message-ID']=make_msgid(domain=sender_domain)
    message['To']=job.recipient
    message['Subject']='JoinNow｜重新設定你的登入密碼'
    message.set_content('找回登入，接續你的好計畫。\n\n請在 30 分鐘內開啟以下連結，設定新的登入密碼：\n'+job.url+'\n\n連結只能使用一次。重設成功後，所有舊登入與其他重設連結都會失效。\n如果不是你提出申請，請忽略這封信；密碼不會因此變更。\nJoinNow 不會要求你回覆密碼。\n')
    if job.subject:
        message.replace_header('Subject',job.subject)
        message.set_content(job.body)
    if job.mode=='local':
        job.directory.mkdir(parents=True,exist_ok=True)
        path=job.directory/(str(time.time_ns())+'-'+secrets.token_hex(4)+'.eml')
        with path.open('xb') as target:target.write(message.as_bytes())
        return
    if job.mode=='brevo':
        sender_name,sender_email=parseaddr(message['From'])
        body={'sender':{'name':sender_name or 'JoinNow','email':sender_email},'to':[{'email':job.recipient}],'subject':str(message['Subject']),'textContent':message.get_content()}
        request=urllib.request.Request('https://api.brevo.com/v3/smtp/email',data=json.dumps(body).encode(),headers={'api-key':os.environ['BREVO_API_KEY'],'Content-Type':'application/json','Accept':'application/json'},method='POST')
        with urllib.request.urlopen(request,timeout=10) as response:
            raw=response.read(4097)
            if response.status!=201 or len(raw)>4096:raise ValueError('Mail provider rejected response')
        receipt=json.loads(raw)
        if not isinstance(receipt,dict) or not isinstance(receipt.get('messageId'),str) or not receipt['messageId']:raise ValueError('Missing mail provider receipt')
        return
    if job.mode!='smtp':raise ValueError('Unsupported mail transport')
    context=ssl.create_default_context();host=os.environ['JOINNOW_SMTP_HOST']
    use_ssl=os.environ.get('JOINNOW_SMTP_TLS','starttls')=='ssl'
    port=int(os.environ.get('JOINNOW_SMTP_PORT','465' if use_ssl else '587'))
    with (smtplib.SMTP_SSL(host,port,timeout=10,context=context) if use_ssl else smtplib.SMTP(host,port,timeout=10)) as smtp:
        if not use_ssl:smtp.starttls(context=context)
        if os.environ.get('JOINNOW_SMTP_USER'):smtp.login(os.environ['JOINNOW_SMTP_USER'],os.environ.get('JOINNOW_SMTP_PASSWORD',''))
        smtp.send_message(message)


def enqueue(job):
    if job is None or job.job_id:return
    def work():
        try:deliver(job)
        except Exception:logging.warning('Account mail delivery failed; check mail configuration. No recipient or token logged.')
    POOL.submit(work)


if __name__=='__main__':
    import argparse
    from email import policy
    from email.parser import BytesParser
    import webbrowser
    parser=argparse.ArgumentParser(description='Preview the latest private local reset mail; never expose this directory through HTTP.')
    parser.add_argument('--kind',choices=('any','reset','verify','change','notice'),default='any',help='Choose a local mail type')
    parser.add_argument('--recipient',help='Choose a recipient in the private local mailbox')
    parser.add_argument('--open',action='store_true',help='Open the selected confirmation link in your browser')
    parser.add_argument('--directory',type=Path,default=Path(__file__).parent/'data'/'reset-mail')
    args=parser.parse_args()
    files=sorted(args.directory.glob('*.eml'))
    def matches(file):
        message=BytesParser(policy=policy.default).parsebytes(file.read_bytes())
        if args.recipient and str(message['To']).lower()!=args.recipient.lower():return False
        body=message.get_content()
        markers={'reset':'/#reset-password=','verify':'/#verify-email=','change':'/#confirm-email-change='}
        return args.kind=='any' or (args.kind=='notice' and not any(marker in body for marker in markers.values())) or (args.kind in markers and markers[args.kind] in body)
    files=[file for file in files if matches(file)]
    if not files:parser.exit(1,'No local reset mail. Start with --local-mail and request a reset first.\n')
    mail=BytesParser(policy=policy.default).parsebytes(files[-1].read_bytes())
    body=mail.get_content();print('To:',mail['To']);print(body)
    if args.open:
        link=next((line.strip() for line in body.splitlines() if '/#' in line and line.strip().startswith(('http://','https://'))),None)
        if not link:parser.exit(0,'This notification has no confirmation link. Use --kind reset, verify or change.\n')
        webbrowser.open(link)
