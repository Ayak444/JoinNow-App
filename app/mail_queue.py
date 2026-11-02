"""Durable private mail spool; DB commits authorize delivery. At-least-once with leases."""
from dataclasses import replace,asdict
from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time

@contextmanager
def connection(path):
    db=sqlite3.connect(path,timeout=15);db.row_factory=sqlite3.Row
    try:
        with db:yield db
    finally:db.close()

def stage(db,job,database):
    identifier=secrets.token_hex(16);directory=Path(database).parent/'mail-spool';directory.mkdir(parents=True,exist_ok=True)
    payload=asdict(job);payload['directory']=str(job.directory);payload.pop('job_id',None);payload.pop('database',None)
    temporary=directory/(identifier+'.pending');target=directory/(identifier+'.json')
    fd=os.open(temporary,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
    with os.fdopen(fd,'w',encoding='utf-8') as stream:json.dump(payload,stream,ensure_ascii=False);stream.flush();os.fsync(stream.fileno())
    os.replace(temporary,target)
    clock=time.time();ttl=1800 if '/#' in job.url else 86400
    db.execute("INSERT INTO mail_jobs(id,status,created,available,expires,attempts) VALUES(?,'queued',?,?,?,0)",(identifier,clock,clock,clock+ttl))
    return replace(job,job_id=identifier,database=str(database))

def run_once(database,deliver=None):
    import recovery
    clock=time.time();lease=secrets.token_hex(16)
    with connection(database) as db:
        db.execute('BEGIN IMMEDIATE')
        db.execute("UPDATE mail_jobs SET status='queued',available=? WHERE status='sending' AND lease_until<=?",(clock,clock))
        row=db.execute("SELECT * FROM mail_jobs WHERE status='queued' AND available<=? ORDER BY created,id LIMIT 1",(clock,)).fetchone()
        if not row:return False
        db.execute("UPDATE mail_jobs SET status='sending',lease=?,lease_until=?,attempts=attempts+1 WHERE id=?",(lease,clock+60,row['id']))
    if not re.fullmatch('[a-f0-9]{32}',row['id']):raise ValueError('Invalid spool identifier')
    file=Path(database).parent/'mail-spool'/(row['id']+'.json');terminal=False
    try:
        if row['expires']<=clock:raise TimeoutError('expired')
        payload=json.loads(file.read_text(encoding='utf-8'));payload['directory']=Path(database).parent/'reset-mail'
        (deliver or recovery.deliver)(recovery.MailJob(**payload))
        status='sent';error=None;terminal=True
    except Exception:
        expired=row['expires']<=clock
        status='failed' if expired or row['attempts']+1>=6 else 'queued'
        error='expired' if expired else 'delivery_error';terminal=status=='failed'
    with connection(database) as db:
        db.execute('BEGIN IMMEDIATE')
        result=db.execute('UPDATE mail_jobs SET status=?,last_error=?,available=?,lease=NULL,lease_until=NULL,finished=? WHERE id=? AND lease=?',
            (status,error,clock+min(900,15*2**row['attempts']),time.time() if terminal else None,row['id'],lease))
        owned=result.rowcount>0
    if terminal and owned:file.unlink(missing_ok=True)
    return True

def counts(database):
    with connection(database) as db:return {row['status']:row['n'] for row in db.execute('SELECT status,COUNT(*) n FROM mail_jobs GROUP BY status')}
