import base64
import os
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch
import uuid
import database
import queue_crypto

class CloudUnitTests(unittest.TestCase):
    def test_queue_encryption_authenticates_payload_and_job(self):
        with patch.dict(os.environ,{'JOINNOW_QUEUE_KEY':base64.urlsafe_b64encode(b'k'*32).decode()}):
            encrypted=queue_crypto.encrypt({'url':'private-token','recipient':'private@example.com'},'id')
            self.assertNotIn('private',encrypted)
            self.assertEqual(queue_crypto.decrypt(encrypted,'id')['url'],'private-token')
            with self.assertRaises(Exception):queue_crypto.decrypt(encrypted,'different-id')
            with self.assertRaises(Exception):queue_crypto.decrypt(encrypted[:-6]+'aaaaaa','id')
        with patch.dict(os.environ,{'JOINNOW_QUEUE_KEY':'invalid'}):
            with self.assertRaises(ValueError):queue_crypto.key_bytes()
    def test_sql_translation_preserves_literals_and_handles_upserts(self):
        sql,returns=database.translate("INSERT OR IGNORE INTO notifications(text,read) VALUES('end: ? read',?)")
        self.assertIn("'end: ? read'",sql);self.assertIn('"read"',sql);self.assertIn('ON CONFLICT DO NOTHING RETURNING id',sql);self.assertTrue(returns)
        sql,_=database.translate('INSERT OR REPLACE INTO maintenance_state VALUES(?,?)')
        self.assertIn('ON CONFLICT (key) DO UPDATE',sql)
    def test_restore_guard_requires_an_independent_direct_host_and_private_schema(self):
        from cloud_data import restore_target
        isolated = 'ep-isolated.ap-southeast-1.aws.neon.tech'
        primary = 'ep-primary.ap-southeast-1.aws.neon.tech'
        dsn = f'postgresql://fixture:fixture@{isolated}/fixture?sslmode=require'
        config = {'DATABASE_URL':dsn,'JOINNOW_PG_SCHEMA':'restore_qa',
                  'JOINNOW_RESTORE_DIRECT_HOST':isolated,'JOINNOW_PRODUCTION_DIRECT_HOST':primary}
        self.assertEqual(restore_target(config), 'restore_qa')
        for changes in (
            {'DATABASE_URL':dsn.replace(isolated,primary),'JOINNOW_RESTORE_DIRECT_HOST':primary},
            {'DATABASE_URL':dsn.replace('ep-isolated.','ep-isolated-pooler.')},
            {'DATABASE_URL':dsn+'&hostaddr=127.0.0.1'},
            {'DATABASE_URL':dsn.replace('sslmode=require','sslmode=disable')},
            {'JOINNOW_PG_SCHEMA':'public'},
            {'JOINNOW_PRODUCTION_DIRECT_HOST':''},
        ):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                restore_target(config | changes)

    def test_startup_diagnostics_never_include_exception_text_or_credentials(self):
        import cloud_start,json
        secret='postgresql://user:private-password@example.invalid/database'
        with patch.dict(os.environ,{'DATABASE_URL':secret,'JOINNOW_QUEUE_KEY':'invalid'}):
            report=cloud_start.failure_report(ValueError(secret))
            self.assertNotIn('private-password',json.dumps(report));self.assertEqual(report['error_type'],'ValueError');self.assertFalse(report['queue_key_valid'])

    def test_cloud_refuses_ephemeral_sqlite_and_forces_secure_cookie(self):
        import cloud_start
        with patch.dict(os.environ,{'RENDER':'true','JOINNOW_DATABASE_BACKEND':'sqlite'}):
            with self.assertRaises(ValueError):cloud_start.configure()
        with patch.dict(os.environ,{'RENDER':'true','JOINNOW_DATABASE_BACKEND':'postgres','JOINNOW_PG_ALLOW_LOCAL':'0','JOINNOW_MAIL_MODE':'disabled','JOINNOW_PUBLIC_URL':'','RENDER_EXTERNAL_URL':'https://example.onrender.com','PORT':'10000'}):
            self.assertEqual(cloud_start.configure(),10000);self.assertEqual(os.environ['JOINNOW_SECURE_COOKIE'],'1');self.assertEqual(os.environ['JOINNOW_PUBLIC_URL'],'https://example.onrender.com')

@unittest.skipUnless(database.postgres(),'Requires the isolated PostgreSQL test runner')
class PostgresPersistenceTests(unittest.TestCase):
    def setUp(self):
        self.old_schema=os.environ['JOINNOW_PG_SCHEMA']
        self.schema='joinnow_persist_'+uuid.uuid4().hex;os.environ['JOINNOW_PG_SCHEMA']=self.schema
        database.initialize();self.temp=tempfile.TemporaryDirectory()
    def tearDown(self):
        try:
            with database.connect() as db:db.raw.execute('DROP SCHEMA "'+self.schema+'" CASCADE')
        finally:os.environ['JOINNOW_PG_SCHEMA']=self.old_schema;self.temp.cleanup()
    def test_cloud_pool_reuses_connections_rolls_back_and_recovers_disconnect(self):
        try:
            with patch.dict(os.environ,{'RENDER':'true'}):
                with database.connect() as db:
                    raw=db.raw
                    self.assertEqual(db.execute('SELECT current_schema()').fetchone()[0],self.schema)
                with self.assertRaises(RuntimeError):
                    with database.connect() as db:
                        self.assertIs(db.raw,raw)
                        db.execute("INSERT INTO members(email,name,password) VALUES('pool@example.invalid','Pool','placeholder')")
                        raise RuntimeError('rollback')
                with database.connect() as db:
                    self.assertIs(db.raw,raw)
                    self.assertEqual(db.execute('SELECT COUNT(*) FROM members').fetchone()[0],0)
                raw.close()  # Simulate a connection closed while it was idle.
                with database.connect() as db:
                    self.assertFalse(db.raw.closed)
                    self.assertEqual(db.execute('SELECT current_schema()').fetchone()[0],self.schema)
        finally:database.close_pool()

    def test_transaction_settings_are_local_and_reapplied(self):
        with database.connect() as db:
            baseline=db.raw.execute("SELECT current_setting('statement_timeout')").fetchone()[0]
            db.raw.commit()
            for finish in (db.commit,db.rollback):
                row=db.execute("SELECT current_setting('statement_timeout') AS statement_timeout,current_setting('lock_timeout') AS lock_timeout,current_setting('idle_in_transaction_session_timeout') AS idle_timeout,current_setting('TimeZone') AS timezone,current_schema() AS schema_name").fetchone()
                self.assertEqual(tuple(row.values()),('15s','15s','30s','UTC',self.schema))
                db.raw.execute("SET LOCAL statement_timeout='42s'")
                finish()
                self.assertEqual(db.raw.execute("SELECT current_setting('statement_timeout')").fetchone()[0],baseline)
                db.raw.commit()

    def test_encrypted_queue_commit_restart_rollback_and_key_mismatch(self):
        import mail_queue,recovery
        root=Path(self.temp.name);path=root/'cloud.sqlite3'
        job=recovery.MailJob('private@example.com','https://example.com/#reset-password=secret','local',root/'reset-mail')
        with database.connect() as db:staged=mail_queue.stage(db,job,path)
        self.assertFalse((root/'mail-spool').exists());self.assertFalse(path.exists())
        with database.connect() as db:
            encrypted=db.execute('SELECT ciphertext FROM mail_payloads').fetchone()[0];self.assertNotIn('secret',encrypted)
        database.initialize();sent=[]
        self.assertTrue(mail_queue.run_once(path,lambda item:sent.append(item)));self.assertEqual(sent[0].url,job.url)
        with database.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM mail_payloads').fetchone()[0],0)
        with self.assertRaises(RuntimeError):
            with database.connect() as db:mail_queue.stage(db,job,path);raise RuntimeError('rollback')
        self.assertFalse(mail_queue.run_once(path,lambda item:self.fail('Rolled-back mail was sent')))
        with database.connect() as db:mail_queue.stage(db,job,path)
        with patch.dict(os.environ,{'JOINNOW_QUEUE_KEY':base64.urlsafe_b64encode(b'z'*32).decode()}):
            with self.assertRaises(ValueError):database.initialize()
    def test_sqlite_migration_encrypted_export_restore_and_empty_target_guard(self):
        import cloud_data,server,mail_queue,recovery
        path=Path(self.temp.name)/'legacy.sqlite3';original=server.DB_PATH
        try:
            with patch.dict(os.environ,{'JOINNOW_DATABASE_BACKEND':'sqlite'}):
                server.DB_PATH=path;server.initialize()
                with server.connect() as db:
                    db.execute("INSERT INTO members(id,email,name,password) VALUES(30,'migration@example.com','Preserved','hash:placeholder')")
                    mail_queue.stage(db,recovery.MailJob('private@example.com','https://example.com/#verify-email=token','local',path.parent/'reset-mail'),path)
            snapshot=cloud_data.snapshot_sqlite(path);counts=cloud_data.import_snapshot(snapshot)
            self.assertEqual(counts['members'],1)
            with self.assertRaises(ValueError):cloud_data.import_snapshot(snapshot)
            with database.connect() as db:
                self.assertGreater(db.execute("INSERT INTO members(email,name,password) VALUES('next@example.com','Next','hash:placeholder')").lastrowid,30)
            bundle=Path(self.temp.name)/'backup.encrypted';cloud_data.export(bundle)
            self.assertNotIn('migration@example.com',bundle.read_text())
            restored=cloud_data.read_export(bundle);second='joinnow_restore_'+uuid.uuid4().hex
            self.assertEqual(restored['source']['schema_version'],22)
            self.assertGreaterEqual(restored['source']['postgres_major'],16)
            self.assertEqual(restored['source']['counts']['members'],2)
            os.environ['JOINNOW_PG_SCHEMA']=second
            try:
                database.initialize();cloud_data.import_snapshot(restored)
                sent=[];self.assertTrue(mail_queue.run_once(path,lambda item:sent.append(item)));self.assertEqual(len(sent),1)
                with database.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM members').fetchone()[0],2)
            finally:
                with database.connect() as db:db.raw.execute('DROP SCHEMA "'+second+'" CASCADE')
                os.environ['JOINNOW_PG_SCHEMA']=self.schema
            bundle.write_text(bundle.read_text()[:-8]+'aaaaaaaa')
            with self.assertRaises(Exception):cloud_data.read_export(bundle)
        finally:server.DB_PATH=original

    def test_default_restore_invalidates_old_bearer_credentials_preserving_password_hash(self):
        import cloud_data
        with database.connect() as db:
            user = db.execute(
                "INSERT INTO members(email,name,password) VALUES('restore@example.test','Fixture','hash:fixture')"
            ).lastrowid
            db.execute("INSERT INTO sessions(token,member_id,expires) VALUES('session',?,9999999999)", (user,))
            db.execute("INSERT INTO password_reset_tokens VALUES('reset',?,0,9999999999)", (user,))
            db.execute("""INSERT INTO email_tokens VALUES('verify',?,'verify','restore@example.test',
                          'restore@example.test',0,9999999999)""", (user,))
        snapshot = cloud_data.snapshot_postgres()
        target = 'joinnow_token_restore_'+uuid.uuid4().hex
        try:
            os.environ['JOINNOW_PG_SCHEMA'] = target
            database.initialize()
            counts = cloud_data.import_snapshot(snapshot)
            for table in ('sessions','password_reset_tokens','email_tokens'):
                self.assertEqual(len(snapshot['tables'][table]),1)
                self.assertEqual(counts[table],0)
            with database.connect() as db:
                self.assertEqual(db.execute('SELECT password FROM members WHERE id=?',(user,)).fetchone()[0],
                                 'hash:fixture')
        finally:
            with database.connect() as db:
                db.raw.execute('DROP SCHEMA "'+target+'" CASCADE')
            os.environ['JOINNOW_PG_SCHEMA'] = self.schema

    def test_feature_tables_backup_restore_and_legacy_backup_compatibility(self):
        import cloud_data, copy, time
        with database.connect() as db:
            host=db.execute("INSERT INTO members(email,name,password) VALUES('feature-backup@example.invalid','Host','placeholder')").lastrowid
            member=db.execute("INSERT INTO members(email,name,password) VALUES('feature-wait@example.invalid','Member','placeholder')").lastrowid
            aid=db.execute("INSERT INTO activities(host_id,title,description,category,start,end,deadline,location,capacity,urgency) VALUES(?,?,?,?,?,?,?,?,?,?)",(host,'Backup','Fixture','運動健身','2027-01-01T12:00:00+08:00','2027-01-01T14:00:00+08:00','2027-01-01T11:00:00+08:00','Entrance',2,'soon')).lastrowid
            pid=db.execute("INSERT INTO participations(activity_id,member_id,role) VALUES(?,?,'HOST')",(aid,host)).lastrowid
            db.execute('INSERT INTO favorites VALUES(?,?,?)',(member,aid,'2026-11-16T12:00:00+08:00'))
            db.execute('INSERT INTO category_follows VALUES(?,?,?)',(member,'運動健身','2026-11-16T12:00:00+08:00'))
            db.execute("INSERT INTO waitlist_entries(activity_id,member_id,created,updated,status) VALUES(?,?,?,?,'APPROVED')",(aid,member,'2026-11-16T12:00:00+08:00','2026-11-16T12:00:00+08:00'))
            db.execute("INSERT INTO attendance VALUES(?,'PRESENT',?,?)",(pid,'2026-11-16T12:00:00+08:00',host))
        bundle=Path(self.temp.name)/'feature-backup.encrypted'
        counts=cloud_data.export(bundle);payload=cloud_data.read_export(bundle)
        self.assertTrue(all(counts[name]==1 for name in cloud_data.ENGAGEMENT_TABLES))
        for legacy in (False,True):
            target='joinnow_feature_restore_'+uuid.uuid4().hex
            snapshot=copy.deepcopy(payload)
            if legacy:
                for name in cloud_data.NEW_TABLES:snapshot['tables'].pop(name)
            os.environ['JOINNOW_PG_SCHEMA']=target
            try:
                database.initialize();actual=cloud_data.import_snapshot(snapshot)
                self.assertTrue(all(actual[name]==(0 if legacy else 1) for name in cloud_data.ENGAGEMENT_TABLES))
                with self.assertRaises(ValueError):cloud_data.import_snapshot(snapshot)
            finally:
                with database.connect() as db:db.raw.execute('DROP SCHEMA "'+target+'" CASCADE')
                os.environ['JOINNOW_PG_SCHEMA']=self.schema

    def test_series_backup_roundtrip_revokes_tickets_and_accepts_previous_19_tables(self):
        import cloud_data,copy,time,hashlib
        with database.connect() as db:
            uid=db.execute("INSERT INTO members(email,name,password) VALUES('series-backup@example.invalid','Host','placeholder')").lastrowid
            aid=db.execute("INSERT INTO activities(host_id,title,description,category,start,end,deadline,location,capacity,urgency) VALUES(?,?,?,?,?,?,?,?,?,?)",(uid,'Series backup','Fixture','其他','2027-01-01T12:00:00+08:00','2027-01-01T14:00:00+08:00','2027-01-01T11:00:00+08:00','Entrance',2,'soon')).lastrowid
            pid=db.execute("INSERT INTO participations(activity_id,member_id,role) VALUES(?,?,'HOST')",(aid,uid)).lastrowid
            sid=db.execute('INSERT INTO activity_series(host_id,title,interval_weeks,count,created,request_key,fingerprint) VALUES(?,?,?,?,?,?,?)',(uid,'Series',1,2,'2026-11-16T12:00:00+08:00',uuid.uuid4().hex,'a'*64)).lastrowid
            db.execute('INSERT INTO series_occurrences VALUES(?,?,?)',(aid,sid,1))
            db.execute('INSERT INTO checkin_tickets(participation_id,digest,created,expires) VALUES(?,?,?,?)',(pid,hashlib.sha256(b'ABCDEFGHIJKL').hexdigest(),time.time(),time.time()+900))
            db.execute("INSERT INTO activity_composition VALUES(?,'draft',?,'2026-11-16')",(uid,'{"revision":"backup","fields":{"title":"private"}}'))
            db.execute("INSERT INTO activity_messages(activity_id,member_id,kind,body,created,request_id) VALUES(?,?,'chat','private note','2026-11-16',?)",(aid,uid,str(uuid.uuid4())))
            db.execute('INSERT INTO activity_chat_state(activity_id,member_id,announcements_only) VALUES(?,?,1)',(aid,uid))
            db.execute('INSERT INTO participation_confirmations VALUES(?,?)',(pid,'2026-11-16'))
            guest=db.execute("INSERT INTO members(email,name,password) VALUES('attachment-synthetic@example.invalid','Participant','placeholder')").lastrowid
            case=db.execute("""INSERT INTO moderation_cases(reporter_id,subject_id,activity_id,kind,description,evidence,created)
                VALUES(?,?,?,'harassment','synthetic','synthetic','2026-11-16')""",(guest,uid,aid)).lastrowid
            db.execute("INSERT INTO activity_covers VALUES(?,?,'2026-11-16')",(aid,'U1lOVEhFVElD'))
            db.execute("INSERT INTO case_attachments VALUES(?,?,'2027-01-01')",(case,'U1lOVEhFVElD'))
            db.execute("INSERT INTO poll_options VALUES(?,'2027-01-01T12:00:00+08:00','2027-01-01T14:00:00+08:00')",(aid,))
            db.execute("INSERT INTO poll_votes VALUES(?,'2027-01-01T12:00:00+08:00',?,'maybe')",(aid,guest))
            db.execute("INSERT INTO member_blocks VALUES(?,?)",(guest,uid))
            db.execute("INSERT INTO event_feedback VALUES(?,?,'good','yes','synthetic','2026-11-16')",(aid,guest))
            db.execute("INSERT INTO product_metrics_daily VALUES('2026-11-16','home',1)")
        bundle=Path(self.temp.name)/'series.encrypted';cloud_data.export(bundle);payload=cloud_data.read_export(bundle)
        self.assertEqual(len(payload['tables']),40);self.assertEqual(len(payload['tables']['checkin_tickets']),1)
        for version in ('current','before_chat_state','before_events'):
            target='joinnow_series_restore_'+uuid.uuid4().hex;snapshot=copy.deepcopy(payload)
            previous=version=='before_events'
            if version=='before_chat_state':snapshot['tables'].pop('activity_chat_state')
            if previous:
                for name in cloud_data.EVENT_TABLES|cloud_data.COMPOSITION_TABLES|cloud_data.MODERATION_TABLES|cloud_data.COMMUNITY_TABLES|cloud_data.V3_TABLES|cloud_data.METRICS_TABLES:snapshot['tables'].pop(name)
            os.environ['JOINNOW_PG_SCHEMA']=target
            try:
                database.initialize();counts=cloud_data.import_snapshot(snapshot)
                self.assertEqual(counts['checkin_tickets'],0)
                self.assertEqual(counts['activity_series'],0 if previous else 1)
                self.assertEqual(counts['series_occurrences'],0 if previous else 1)
                self.assertEqual(counts['activity_chat_state'],int(version=='current'))
                for table in ('activity_composition','activity_messages','participation_confirmations','activity_covers','case_attachments','poll_options','poll_votes','member_blocks','event_feedback','product_metrics_daily'):
                    self.assertEqual(counts[table],0 if previous else 1)
            finally:
                with database.connect() as db:db.raw.execute('DROP SCHEMA "'+target+'" CASCADE')
                os.environ['JOINNOW_PG_SCHEMA']=self.schema

if __name__=='__main__':unittest.main()
