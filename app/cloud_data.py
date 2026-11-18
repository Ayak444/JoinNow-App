"""Explicit cloud initialization, consistent encrypted exports and empty-target imports.

No credentials, addresses or message bodies are printed. Never overwrites populated data.
"""
import argparse
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time
import database
import queue_crypto

TABLES=('members','sessions','session_records','mail_jobs','auth_limits','password_attempts',
 'password_reset_tokens','password_reset_limits','email_tokens','activities','applications',
 'participations','waitlist_entries','favorites','category_follows','attendance','activity_series','series_occurrences','checkin_tickets','notifications','notification_settings','mail_payloads','activity_composition','activity_creation_requests','moderation_cases','moderation_audit','moderation_policy','participation_confirmations','activity_messages','poll_options','poll_votes','member_blocks','event_feedback','activity_covers','case_attachments','image_upload_budget','product_metrics_preferences','product_metrics_budget','product_metrics_daily')
ENGAGEMENT_TABLES={'waitlist_entries','favorites','category_follows','attendance'}
EVENT_TABLES={'activity_series','series_occurrences','checkin_tickets'}
COMPOSITION_TABLES={'activity_composition','activity_creation_requests'}
MODERATION_TABLES={'moderation_cases','moderation_audit','moderation_policy','participation_confirmations'}
COMMUNITY_TABLES={'activity_messages'}
V3_TABLES={'poll_options','poll_votes','member_blocks','event_feedback','activity_covers','case_attachments','image_upload_budget'}
METRICS_TABLES={'product_metrics_preferences','product_metrics_budget','product_metrics_daily'}
NEW_TABLES=METRICS_TABLES|V3_TABLES|ENGAGEMENT_TABLES|EVENT_TABLES|COMPOSITION_TABLES|MODERATION_TABLES|COMMUNITY_TABLES
LEGACY_TABLES=set(TABLES)-NEW_TABLES
FORMAT='joinnow-postgres-backup-v1'

def snapshot_sqlite(path):
    path=Path(path).resolve()
    if not path.is_file():raise ValueError('Source SQLite file does not exist')
    source=sqlite3.connect(path.as_uri()+'?mode=ro',uri=True);source.row_factory=sqlite3.Row
    try:
        source.execute('BEGIN')
        if source.execute('PRAGMA user_version').fetchone()[0] not in (10,11,12,13,14,15,16,17,18,19):raise ValueError('Unsupported SQLite schema version')
        if source.execute('PRAGMA integrity_check').fetchone()[0]!='ok' or source.execute('PRAGMA foreign_key_check').fetchall():raise ValueError('Source integrity check failed')
        existing=set(database.table_names(source))
        tables={name:([dict(row) for row in source.execute('SELECT * FROM "'+name+'"')] if name in existing else []) for name in TABLES if name!='mail_payloads'}
        if not (LEGACY_TABLES-{'mail_payloads'})<=existing:raise ValueError('Missing source tables')
        payloads=[]
        for row in tables['mail_jobs']:
            if row['status'] not in ('queued','sending'):continue
            identifier=row['id']
            if not re.fullmatch('[a-f0-9]{32}',identifier):raise ValueError('Invalid queued mail id')
            payload=json.loads((path.parent/'mail-spool'/(identifier+'.json')).read_text(encoding='utf-8'))
            payloads.append({'job_id':identifier,'ciphertext':queue_crypto.encrypt(payload,identifier)})
        tables['mail_payloads']=payloads
        return {'format':FORMAT,'created':time.time(),'queue_key_id':queue_crypto.key_id(),'tables':tables}
    finally:source.close()

def snapshot_postgres():
    with database.connect() as db:
        # Establish one consistent snapshot before any reads or advisory lock.
        db.raw.execute('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
        db.configure()
        existing=set(database.table_names(db))
        if not LEGACY_TABLES<=existing:raise ValueError('Missing source tables')
        tables={name:([dict(row) for row in db.execute('SELECT * FROM "'+name+'"')] if name in existing else []) for name in TABLES}
    return {'format':FORMAT,'created':time.time(),'queue_key_id':queue_crypto.key_id(),'tables':tables}

def export(destination):
    destination=Path(destination)
    payload=snapshot_postgres();encrypted=queue_crypto.encrypt(payload,FORMAT)
    # Exclusive create prevents replacing an older recovery point.
    with destination.open('x',encoding='utf-8') as stream:stream.write(encrypted)
    return {name:len(rows) for name,rows in payload['tables'].items()}

def read_export(path):
    payload=queue_crypto.decrypt(Path(path).read_text(encoding='utf-8'),FORMAT)
    if payload.get('format')!=FORMAT:raise ValueError('Unsupported backup format')
    return payload

def import_snapshot(payload,revoke_sessions=True,disable_demo_logins=False):
    if payload.get('format')!=FORMAT or payload.get('queue_key_id')!=queue_crypto.key_id():raise ValueError('Wrong backup format or encryption key')
    tables=dict(payload.get('tables',{}))
    if set(tables) in (LEGACY_TABLES,LEGACY_TABLES|ENGAGEMENT_TABLES,LEGACY_TABLES|ENGAGEMENT_TABLES|EVENT_TABLES,set(TABLES)-V3_TABLES-METRICS_TABLES-MODERATION_TABLES-COMMUNITY_TABLES,set(TABLES)-V3_TABLES-METRICS_TABLES-COMMUNITY_TABLES,set(TABLES)-V3_TABLES-METRICS_TABLES,set(TABLES)-METRICS_TABLES):tables.update({name:[] for name in set(TABLES)-set(tables)})
    if set(tables)!=set(TABLES) or any(not isinstance(rows,list) for rows in tables.values()):raise ValueError('Invalid backup tables')
    # Validate payload authentication before any target writes.
    payload_ids=set()
    for row in tables['mail_payloads']:
        queue_crypto.decrypt(row['ciphertext'],row['job_id']);payload_ids.add(row['job_id'])
    if any(row['id'] not in payload_ids for row in tables['mail_jobs'] if row['status'] in ('queued','sending')):raise ValueError('Missing queued mail payload')
    with database.connect() as db:
        db.lock()
        if any(db.execute('SELECT 1 FROM "'+name+'" LIMIT 1').fetchone() for name in TABLES):raise ValueError('Target database must be empty; existing data was preserved')
        for name in TABLES:
            if name=='checkin_tickets':continue  # Restored tickets are always invalidated.
            columns={row[0] for row in db.execute('SELECT column_name FROM information_schema.columns WHERE table_schema=current_schema() AND table_name=?',(name,))}
            for row in tables[name]:
                if not row or not set(row)<=columns:raise ValueError('Invalid backup columns')
                fields=','.join('"'+key+'"' for key in row)
                db.execute('INSERT INTO "'+name+'" ('+fields+') VALUES ('+','.join('?' for _ in row)+')',tuple(row.values()))
        for name in database.SERIAL_TABLES:
            # Sequence advances are nontransactional in PostgreSQL; empty-target guard remains authoritative.
            db.execute("SELECT setval(pg_get_serial_sequence(?, 'id'),GREATEST(COALESCE(MAX(id),0),1),COUNT(*)>0) FROM "+name,(name,))
        actual={name:db.execute('SELECT COUNT(*) FROM "'+name+'"').fetchone()[0] for name in TABLES}
        if actual!={name:(0 if name=='checkin_tickets' else len(rows)) for name,rows in tables.items()}:raise ValueError('Imported row counts do not match')
        db.execute("UPDATE mail_jobs SET status='queued',lease=NULL,lease_until=NULL,available=? WHERE status='sending'",(time.time(),))
        if revoke_sessions:
            db.execute("UPDATE session_records SET ended_at=?,end_reason='restored' WHERE ended_at IS NULL",(time.time(),));db.execute('DELETE FROM sessions')
        if disable_demo_logins:
            import server
            for row in db.execute('SELECT id,email FROM members').fetchall():
                if row['email'].lower().endswith('@joinnow.local'):
                    db.execute('UPDATE members SET password=? WHERE id=?',(server.password_hash(secrets.token_urlsafe(32)),row['id']))
        return actual

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--env-file',required=True)
    group=parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--check',action='store_true');group.add_argument('--initialize',action='store_true')
    group.add_argument('--migrate-sqlite',type=Path);group.add_argument('--export',type=Path);group.add_argument('--restore',type=Path)
    args=parser.parse_args()
    try:
        import service_env
        service_env.load(args.env_file,override=True)
        if not database.postgres():raise ValueError('PostgreSQL backend must be explicitly enabled')
        if args.check:
            queue_crypto.key_bytes()
            with database.connect() as db:
                version=int(db.execute('SHOW server_version_num').fetchone()[0])
                if version<160000:raise ValueError('PostgreSQL 16 or newer is required')
            print(json.dumps({'ok':True,'backend':'postgres','tls':'verify-full','queue_key':'valid','server_major':version//10000}));return
        database.initialize()
        result={'initialized':True}
        if args.migrate_sqlite:result=import_snapshot(snapshot_sqlite(args.migrate_sqlite),disable_demo_logins=True)
        elif args.export:result=export(args.export)
        elif args.restore:result=import_snapshot(read_export(args.restore))
        print(json.dumps({'ok':True,'result':result}))
    except Exception as error:
        # libpq errors may contain the full connection string; never print exception text.
        print(json.dumps({'ok':False,'error_type':type(error).__name__,'hint':'Check private configuration, connectivity, key and empty-target requirement; no existing data was overwritten.'}))
        raise SystemExit(1)

if __name__=='__main__':main()
