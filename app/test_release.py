import json
from datetime import timedelta
import os
import threading
import database
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
import server
import recovery
import mail_queue
import operations
import test_server as fixtures
Client=fixtures.Client

class ReleaseTests(unittest.TestCase):
    setUpClass=classmethod(fixtures.JoinNowTests.setUpClass.__func__)
    tearDownClass=classmethod(fixtures.JoinNowTests.tearDownClass.__func__)
    setUp=fixtures.JoinNowTests.setUp
    def test_workspace_sql_pages_and_scope(self):
        for n in range(24):self.host.call('/activities','POST',self.payload|{'title':f'Paged {n}'})
        first=self.host.call('/dashboard?tab=hosted&page_size=12')[1];second=self.host.call('/dashboard?tab=hosted&page_size=12&page=2')[1]
        self.assertEqual(first['pagination']['total'],25);self.assertEqual(len(first['items']),12)
        self.assertFalse({r['id'] for r in first['items']} & {r['id'] for r in second['items']})
        self.assertEqual(self.member.call('/dashboard?tab=hosted')[1]['pagination']['total'],0)
        self.assertEqual(self.host.call('/dashboard?tab=hosted&q=Paged%2023')[1]['pagination']['total'],1)
    def test_activity_pages_bounded_and_stable(self):
        for n in range(26):self.host.call('/activities','POST',self.payload|{'title':f'Paged {n}'})
        a=self.host.call('/activities?page_size=12')[1];b=self.host.call('/activities?page_size=12&page=2')[1]
        self.assertEqual(a['pagination']['total'],27);self.assertEqual(len(a['activities']),12)
        self.assertFalse({r['id'] for r in a['activities']} & {r['id'] for r in b['activities']})
        for q in ('page=0','page_size=51','page=no'):self.assertEqual(self.host.call('/activities?'+q)[0],400)
    def stage(self):
        job=recovery.MailJob('test@example.com','http://127.0.0.1/#verify-email='+'x'*43,'local',server.DB_PATH.parent/'reset-mail','Test','Private token test')
        with server.connect() as db:return mail_queue.stage(db,job,server.DB_PATH)
    def test_mail_survives_restart_and_retries(self):
        job=self.stage();server.initialize()
        with patch('recovery.deliver',side_effect=OSError('secret must not log')):self.assertTrue(mail_queue.run_once(server.DB_PATH))
        with server.connect() as db:
            row=db.execute('SELECT * FROM mail_jobs WHERE id=?',(job.job_id,)).fetchone();self.assertEqual(row['status'],'queued');self.assertEqual(row['attempts'],1);self.assertEqual(row['last_error'],'delivery_error')
            db.execute('UPDATE mail_jobs SET available=0')
        sent=[];self.assertTrue(mail_queue.run_once(server.DB_PATH,lambda value:sent.append(value)))
        self.assertEqual(len(sent),1);self.assertEqual(mail_queue.counts(server.DB_PATH)['sent'],1)
    def test_mail_lease_recovery_and_expiration(self):
        job=self.stage()
        with server.connect() as db:db.execute("UPDATE mail_jobs SET status='sending',lease='old',lease_until=0,expires=0")
        sent=[];mail_queue.run_once(server.DB_PATH,lambda value:sent.append(value));self.assertEqual(sent,[]);self.assertEqual(mail_queue.counts(server.DB_PATH)['failed'],1)
    def test_rolled_back_job_is_never_sent(self):
        job=None
        try:
            with server.connect() as db:job=mail_queue.stage(db,recovery.MailJob('test@example.com','','local',server.DB_PATH.parent/'reset-mail'),server.DB_PATH);raise ValueError('rollback')
        except ValueError:pass
        self.assertFalse(mail_queue.run_once(server.DB_PATH))
    def test_complete_backup_restore_includes_private_spool(self):
        job=self.stage();before=None
        with operations.db(server.DB_PATH) as db:before=operations.table_counts(db)
        with tempfile.TemporaryDirectory(dir=self.temp.name) as folder:
            bundle=Path(folder)/'bundle';target=Path(folder)/'restored';operations.backup(server.DB_PATH,bundle);result=operations.restore(bundle,target)
            self.assertEqual(result['counts'],before);self.assertTrue((target/'mail-spool'/(job.job_id+'.json')).exists())
            self.assertTrue(mail_queue.run_once(target/'database.sqlite3',lambda value:None))
            with self.assertRaises(ValueError):operations.restore(bundle,target)
    def test_restore_rejects_tampering(self):
        with tempfile.TemporaryDirectory(dir=self.temp.name) as folder:
            bundle=Path(folder)/'bundle';operations.backup(server.DB_PATH,bundle)
            with (bundle/'database.sqlite3').open('ab') as stream:stream.write(b'changed')
            with self.assertRaises(ValueError):operations.restore(bundle,Path(folder)/'restore')
    def test_scheduler_heartbeat_backup_and_reminder(self):
        seen=[];operations.tick(server.DB_PATH,lambda:seen.append(True));operations.tick(server.DB_PATH,lambda:seen.append(True))
        self.assertEqual(len(seen),1);self.assertTrue(operations.health(server.DB_PATH)['ok'])

    def test_cloud_mail_sleeps_when_empty_and_wakes_after_password_reset(self):
        calls = []
        scanned = threading.Event()
        sent = threading.Event()
        original = mail_queue.next_due
        stop = threading.Event()

        def observe(path):
            value = original(path)
            calls.append(value)
            scanned.set()
            return value

        def deliver(job):
            self.assertEqual(job.recipient, 'user1@example.com')
            self.assertIn('#reset-password=', job.url)
            sent.set()

        operations.mail_wake.clear()
        with patch.object(mail_queue, 'next_due', side_effect=observe), patch('recovery.deliver', side_effect=deliver):
            worker = threading.Thread(target=operations.run_cloud_mail, args=(server.DB_PATH,stop))
            worker.start()
            try:
                self.assertTrue(scanned.wait(5))
                self.assertFalse(sent.wait(2.1))
                self.assertEqual(calls,[None])
                with patch.dict(os.environ, {'JOINNOW_MAIL_MODE':'local'}):
                    self.assertEqual(Client(self.base).call('/password-reset/request','POST',
                                                          {'email':'user1@example.com'})[0],200)
                if not database.postgres():
                    operations.mail_wake.set()  # PostgreSQL HTTP enqueues this signal after commit.
                self.assertTrue(sent.wait(5))
            finally:
                stop.set()
                operations.mail_wake.set()
                worker.join(5)
                operations.mail_wake.clear()
        self.assertFalse(worker.is_alive())
        self.assertEqual(mail_queue.counts(server.DB_PATH).get('sent'),1)

    def test_due_reminder_is_visible_and_idempotent(self):
        start=server.now()+timedelta(minutes=45)
        stale=(start-timedelta(days=45)).date().isoformat()
        with server.connect() as db:
            db.execute('INSERT INTO product_metrics_daily(day,event,total) VALUES(?,?,?)',
                       (stale,'search',1))
            db.execute('UPDATE activities SET start=?,deadline=? WHERE id=?',
                       (start.isoformat(),(start-timedelta(minutes=15)).isoformat(),self.id))
        if not database.postgres():
            with server.connect() as db:
                operations.refresh_reminders(db,server.refresh_inbox)
        for _ in range(2):
            status,result=self.host.call('/notifications?kind=reminder')
            self.assertEqual(status,200,result)
            self.assertEqual(sum((row.get('event_key') or '').startswith('start:') for row in result['notifications']),1)
        with server.connect() as db:
            self.assertIsNone(db.execute('SELECT day FROM product_metrics_daily WHERE day=?',(stale,)).fetchone())

    def test_postgres_health_probes_never_open_a_database_connection(self):
        import urllib.request
        with patch('server.database.postgres',return_value=True), patch('server.connect',side_effect=AssertionError):
            for path in ('/readyz', '/healthz'):
                with urllib.request.urlopen(self.base+path,timeout=3) as response:
                    self.assertEqual(response.status,200)
                    self.assertTrue(json.load(response)['ok'])

if __name__=='__main__':unittest.main(verbosity=2)
