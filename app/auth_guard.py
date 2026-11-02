"""Persistent admission budgets and credential-failure limits. Caller holds BEGIN IMMEDIATE."""
import hashlib
import ipaddress
import math
import time

class Blocked(Exception):
    def __init__(self,action,scope,retry_after):
        self.action,self.scope,self.retry_after=action,scope,max(1,math.ceil(retry_after))
        self.message='登入嘗試較頻繁，請稍候再試。' if action=='login' else '建立帳號嘗試較頻繁，請稍候再試。'

def source(ip):
    try:
        address=ipaddress.ip_address(ip)
        address=getattr(address,'ipv4_mapped',None) or address
        return str(address) if address.version==4 else str(ipaddress.ip_network(str(address)+'/64',strict=False))
    except ValueError:return 'unknown-source'

def hashed(value):return hashlib.sha256(value.encode()).hexdigest()
def identity(email):return hashed(email.strip().lower())
def pair_key(email,ip):return 'login-credential:'+hashed(email.strip().lower()+'\0'+source(ip))

def row(db,key,window,clock):
    value=db.execute('SELECT * FROM auth_limits WHERE bucket=?',(key,)).fetchone()
    return value if value and clock-value['window_started']<window else None

def increment(db,key,window,clock,account=None):
    previous=row(db,key,window,clock)
    if previous:db.execute('UPDATE auth_limits SET attempts=attempts+1 WHERE bucket=?',(key,))
    else:db.execute('INSERT OR REPLACE INTO auth_limits VALUES(?,?,?,?,?)',(key,account,1,clock,window))

def reserve(db,ip,action):
    clock=time.time();key=hashed(source(ip))
    db.execute('DELETE FROM auth_limits WHERE window_started+window_seconds<=?',(clock,))
    rules=[('login-minute:'+key,30,60),('login-window:'+key,100,900)] if action=='login' else [('register-attempt:'+key,10,900)]
    checks=rules+([('register-created:'+key,5,3600)] if action=='register' else [])
    waits=[]
    for bucket,limit,window in checks:
        previous=row(db,bucket,window,clock)
        if previous and previous['attempts']>=limit:waits.append(previous['window_started']+window-clock)
    if waits:raise Blocked(action,'source',max(waits))
    for bucket,limit,window in rules:increment(db,bucket,window,clock)
    # Even malformed credential fields consume the admitted source attempt.
    db.commit()
    db.execute('BEGIN IMMEDIATE')
    # Recheck creation capacity after reacquiring the write lock; concurrent requests
    # may have created an account between admission and this credential transaction.
    if action=='register':
        clock=time.time();previous=row(db,'register-created:'+key,3600,clock)
        if previous and previous['attempts']>=5:raise Blocked(action,'source',previous['window_started']+3600-clock)

def check_credentials(db,email,ip):
    clock=time.time();previous=row(db,pair_key(email,ip),900,clock)
    if previous and previous['attempts']>=5:raise Blocked('login','credential',previous['window_started']+900-clock)

def failed(db,email,ip):
    clock=time.time();key=pair_key(email,ip)
    increment(db,key,900,clock,identity(email));value=row(db,key,900,clock)
    db.commit()
    if value['attempts']>=5:raise Blocked('login','credential',value['window_started']+900-clock)

def succeeded(db,email,ip):db.execute('DELETE FROM auth_limits WHERE bucket=?',(pair_key(email,ip),))
def created(db,ip):increment(db,'register-created:'+hashed(source(ip)),3600,time.time())
def clear_identity(db,email):db.execute('DELETE FROM auth_limits WHERE identity=?',(identity(email),))
