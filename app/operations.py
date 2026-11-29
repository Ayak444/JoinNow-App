"""Consistent DB+mail-spool backup bundles, restore verification and maintenance heartbeat."""
from datetime import datetime,timezone
from contextlib import contextmanager
import hashlib
import logging
import json
import os
from pathlib import Path
import shutil
import sqlite3
import database as storage
import threading
import time
import uuid

@contextmanager
def db(path):
    with storage.connect(path) as connection:yield connection


def table_counts(connection):
    names=storage.table_names(connection)
    return {name:connection.execute('SELECT COUNT(*) FROM "'+name+'"').fetchone()[0] for name in names}

def checksum(file):return hashlib.sha256(file.read_bytes()).hexdigest()

def backup(database,destination):
    if storage.postgres():raise ValueError("Use cloud_data.py export for PostgreSQL backups")
    database=Path(database);destination=Path(destination)
    if destination.exists():raise ValueError('Backup destination already exists')
    destination.parent.mkdir(parents=True,exist_ok=True);temporary=destination.parent/('.partial-'+uuid.uuid4().hex);temporary.mkdir()
    try:
        with db(database) as guard:
            guard.execute('BEGIN IMMEDIATE')
            with db(database) as source,db(temporary/'database.sqlite3') as target:
                source.backup(target)
                if target.execute('PRAGMA integrity_check').fetchone()[0]!='ok' or target.execute('PRAGMA foreign_key_check').fetchall():raise ValueError('Backup integrity failure')
                counts=table_counts(target)
                jobs=target.execute("SELECT id FROM mail_jobs WHERE status IN ('queued','sending')").fetchall() if 'mail_jobs' in counts else []
                spool=temporary/'mail-spool';spool.mkdir()
                for row in jobs:
                    identifier=row['id']
                    if len(identifier)!=32 or any(c not in '0123456789abcdef' for c in identifier):raise ValueError('Invalid spool id')
                    shutil.copyfile(database.parent/'mail-spool'/(identifier+'.json'),spool/(identifier+'.json'))
        files={str(p.relative_to(temporary)).replace('\\','/'):checksum(p) for p in temporary.rglob('*') if p.is_file()}
        manifest={'created':datetime.now(timezone.utc).isoformat(),'counts':counts,'files':files}
        (temporary/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf-8');os.replace(temporary,destination)
        return manifest
    except Exception:
        shutil.rmtree(temporary);raise

def restore(bundle,destination,revoke_sessions=False):
    bundle=Path(bundle).resolve();destination=Path(destination)
    if destination.exists():raise ValueError('Restore destination must be a new directory')
    manifest=json.loads((bundle/'manifest.json').read_text(encoding='utf-8'))
    for name,digest in manifest['files'].items():
        file=(bundle/name).resolve()
        if not file.is_relative_to(bundle) or checksum(file)!=digest:raise ValueError('Backup checksum mismatch')
    destination.parent.mkdir(parents=True,exist_ok=True);temporary=destination.parent/('.restore-'+uuid.uuid4().hex);temporary.mkdir()
    try:
        shutil.copyfile(bundle/'database.sqlite3',temporary/'database.sqlite3');shutil.copytree(bundle/'mail-spool',temporary/'mail-spool')
        with db(temporary/'database.sqlite3') as target:
            if target.execute('PRAGMA integrity_check').fetchone()[0]!='ok' or target.execute('PRAGMA foreign_key_check').fetchall() or table_counts(target)!=manifest['counts']:raise ValueError('Restored counts/integrity mismatch')
            if 'mail_jobs' in manifest['counts']:target.execute("UPDATE mail_jobs SET status='queued',lease=NULL,lease_until=NULL,available=? WHERE status='sending'",(time.time(),))
            if revoke_sessions:
                target.execute("UPDATE session_records SET ended_at=?,end_reason='restored' WHERE ended_at IS NULL",(time.time(),));target.execute('DELETE FROM sessions')
        os.replace(temporary,destination)
        return {'verified':True,'counts':manifest['counts'],'sessions_revoked':revoke_sessions}
    except Exception:shutil.rmtree(temporary);raise

def record(database,key,value):
    with db(database) as connection:connection.execute('INSERT OR REPLACE INTO maintenance_state VALUES(?,?)',(key,str(value)))

def tick(database,reminders,backup_interval=86400):
    import mail_queue
    clock=time.time()
    with db(database) as connection:state={r['key']:r['value'] for r in connection.execute('SELECT * FROM maintenance_state')}
    if clock-float(state.get('reminders',0))>=60:reminders();record(database,'reminders',clock)
    mail_queue.run_once(database)
    if not storage.postgres() and clock-float(state.get('backup',0))>=backup_interval:
        directory=Path(database).parent/'backups';target=directory/('auto-'+datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S')+'-'+uuid.uuid4().hex[:6])
        backup(database,target);record(database,'backup',clock)
        for old in sorted(directory.glob('auto-*'))[:-7]:
            if old.is_dir() and old.resolve().parent==directory.resolve():shutil.rmtree(old)
    record(database,'heartbeat',time.time());record(database,'error','')

mail_wake = threading.Event()


def refresh_reminders(connection, reminders):
    """Refresh in-app notifications on authenticated reads, at most once a minute."""
    clock = time.time()

    def is_due():
        row = connection.execute("SELECT value FROM maintenance_state WHERE key='reminders'").fetchone()
        return row is None or clock - float(row[0]) >= 60

    if not is_due():
        return
    connection.execute('BEGIN IMMEDIATE')
    # Another request may have processed the same work while we waited for the lock.
    if is_due():
        reminders(connection)
        connection.execute('INSERT OR REPLACE INTO maintenance_state VALUES(?,?)', ('reminders', str(clock)))


def run_cloud_mail(database, stop):
    import mail_queue

    timeout = 0
    while not stop.is_set():
        mail_wake.wait(timeout)
        mail_wake.clear()
        try:
            while not stop.is_set():
                due = mail_queue.next_due(database)
                timeout = None if due is None else max(0, due - time.time())
                if timeout != 0:
                    break
                if not mail_queue.run_once(database):
                    # Another instance may have just claimed the job.
                    continue
        except Exception:
            logging.warning('Mail worker could not read or update the queue.')
            timeout = 360


def start(database,reminders):
    stop=threading.Event()
    def work():
        while not stop.is_set():
            try:tick(database,reminders)
            except Exception:record(database,'error','maintenance_error')
            stop.wait(2)
    target = (lambda: run_cloud_mail(database, stop)) if storage.postgres() else work
    thread=threading.Thread(target=target,name='joinnow-maintenance',daemon=True);thread.start();return stop,thread

def health(database):
    import mail_queue
    with db(database) as connection:
        connection.execute('SELECT 1');state={r['key']:r['value'] for r in connection.execute('SELECT * FROM maintenance_state')}
    fresh=time.time()-float(state.get('heartbeat',0))<90
    return {'ok':fresh and not state.get('error'),'worker_fresh':fresh,'backup_mode':'external_required' if storage.postgres() else 'local_bundle','backup_age_seconds':round(time.time()-float(state.get('backup',0))) if state.get('backup') else None,'mail':mail_queue.counts(database)}
