"""Isolated HTTP recovery tests; no external mail delivery."""
import concurrent.futures
from email import policy
from email.parser import BytesParser
import hashlib
import os
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch,MagicMock
import recovery
import server
import test_server as fixtures
Client=fixtures.Client


class RecoveryTests(unittest.TestCase):
    setUpClass=classmethod(fixtures.JoinNowTests.setUpClass.__func__)
    tearDownClass=classmethod(fixtures.JoinNowTests.tearDownClass.__func__)

    def setUp(self):
        fixtures.JoinNowTests.setUp(self)
        self.env=patch.dict(os.environ,{'JOINNOW_MAIL_MODE':'local'});self.env.start();self.addCleanup(self.env.stop)
        self.jobs=[]
        self.delivery=patch('recovery.enqueue',side_effect=lambda job:self.jobs.append(job) if job else None)
        self.delivery.start();self.addCleanup(self.delivery.stop)
        self.anon=Client(self.base)

    def request(self,email='user1@example.com'):
        response=self.anon.call('/password-reset/request','POST',{'email':email})
        self.assertEqual(response[0],200,response)
        return self.jobs[-1].url.split('#reset-password=')[1] if self.jobs else None

    def confirm(self,token,password='New Password123!'):
        return self.anon.call('/password-reset/confirm','POST',{'token':token,'new_password':password,'confirm_password':password})

    def test_generic_request_no_account_or_token_disclosure(self):
        known=self.anon.call('/password-reset/request','POST',{'email':'user1@example.com'})
        unknown=self.anon.call('/password-reset/request','POST',{'email':'missing@example.com'})
        limited=self.anon.call('/password-reset/request','POST',{'email':'user1@example.com'})
        self.assertEqual(known,unknown);self.assertEqual(known,limited)
        self.assertEqual(len(self.jobs),1)
        self.assertNotIn('token',str(known));self.assertNotIn('user1',str(known))
        job=self.jobs[0];token=job.url.split('#reset-password=')[1]
        self.assertEqual(len(token),43)
        with server.connect() as db:
            row=db.execute('SELECT * FROM password_reset_tokens').fetchone()
            self.assertEqual(row['digest'],hashlib.sha256(token.encode()).hexdigest())
            self.assertNotIn(token,str(tuple(row)))
        self.assertEqual(self.anon.call('/password-reset/request','POST',{'email':'invalid'})[0],400)
        self.assertTrue(self.anon.call('/password-reset/config')[1]['available'])
        info=self.anon.call('/password-reset/validate','POST',{'token':token})[1]
        self.assertGreater(info['expires_in'],0);self.assertLessEqual(info['expires_in'],1800)

    def test_single_use_reset_revokes_all_sessions_and_other_links(self):
        before=self.member.call('/me')[1]['user'];other=self.other.call('/me')[1]['user']
        extra=Client(self.base);extra.call('/login','POST',{'email':'user1@example.com','password':'TestPassword123!'})
        first=self.request()
        with patch('recovery.time.time',return_value=time.time()+61):second=self.request()
        self.assertNotEqual(first,second)
        self.assertEqual(self.anon.call('/password-reset/validate','POST',{'token':first})[0],200)
        code,result=self.confirm(first,'  New Password123!  ')
        self.assertEqual(code,200,result)
        self.assertIsNone(self.member.call('/me')[1]['user']);self.assertIsNone(extra.call('/me')[1]['user'])
        self.assertEqual(self.other.call('/me')[1]['user'],other)
        for token in (first,second):
            self.assertEqual(self.anon.call('/password-reset/validate','POST',{'token':token})[0],400)
            self.assertEqual(self.confirm(token)[0],400)
        self.assertEqual(self.anon.call('/login','POST',{'email':'user1@example.com','password':'TestPassword123!'})[0],401)
        self.assertEqual(self.anon.call('/login','POST',{'email':'user1@example.com','password':'  New Password123!  '})[0],200)
        self.assertEqual(self.anon.call('/me')[1]['user'],before)

    def test_expired_malformed_and_missing_tokens(self):
        token=self.request()
        with server.connect() as db:db.execute('UPDATE password_reset_tokens SET expires=?',(time.time()-1,))
        for invalid in (token,'x'*43,'short',None,[],{'token':token}):
            self.assertEqual(self.confirm(invalid)[0],400)
            self.assertEqual(self.anon.call('/password-reset/validate','POST',{'token':invalid})[0],400)
        self.assertIsNotNone(self.member.call('/me')[1]['user'])

    def test_invalid_password_does_not_consume_link(self):
        token=self.request()
        for password,confirmation in [('short','short'),('x'*129,'x'*129),('        ','        '),('TestPassword123!','TestPassword123!'),('New Password123!','different'),(None,None)]:
            code,result=self.anon.call('/password-reset/confirm','POST',{'token':token,'new_password':password,'confirm_password':confirmation})
            self.assertEqual(code,400,result)
            self.assertEqual(self.anon.call('/password-reset/validate','POST',{'token':token})[0],200)
        self.assertEqual(self.confirm(token)[0],200)

    def test_regular_password_change_invalidates_reset_links(self):
        token=self.request()
        self.assertEqual(self.member.call('/security/password','POST',{'current_password':'TestPassword123!','new_password':'Changed123!','confirm_password':'Changed123!'})[0],200)
        self.assertEqual(self.confirm(token)[0],400)

    def test_recovery_clears_password_attempt_lock(self):
        uid=self.member.call('/me')[1]['user']['id']
        with server.connect() as db:db.execute('INSERT INTO password_attempts VALUES(?,?,?)',(uid,5,time.time()))
        self.assertEqual(self.confirm(self.request())[0],200)
        with server.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM password_attempts WHERE member_id=?',(uid,)).fetchone()[0],0)

    def test_parallel_consumption_has_one_winner(self):
        token=self.request()
        body={'token':token,'new_password':'Changed123!','confirm_password':'Changed123!'}
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            codes=list(pool.map(lambda _:Client(self.base).call('/password-reset/confirm','POST',body)[0],range(2)))
        self.assertEqual(sorted(codes),[200,400])

    def test_reset_rollback_preserves_password_sessions_and_token(self):
        token=self.request()
        with patch('server.stamp',side_effect=RuntimeError('test failure')):self.assertEqual(self.confirm(token)[0],500)
        self.assertIsNotNone(self.member.call('/me')[1]['user'])
        self.assertEqual(self.anon.call('/password-reset/validate','POST',{'token':token})[0],200)
        self.assertEqual(self.confirm(token)[0],200)

    def test_request_limits_and_local_mode_are_not_public(self):
        start=time.time()
        for offset in range(6):
            with patch('recovery.time.time',return_value=start+61*offset):self.request()
        self.assertEqual(len(self.jobs),5)
        cfg=recovery.configuration('http://127.0.0.1:8000',False)
        self.assertFalse(cfg['available'])
        with patch.dict(os.environ,{'JOINNOW_MAIL_MODE':'disabled'}):
            for email in ('user1@example.com','missing@example.com'):
                self.assertEqual(self.anon.call('/password-reset/request','POST',{'email':email})[0],503)
        with patch.dict(os.environ,{'JOINNOW_MAIL_MODE':'smtp','JOINNOW_SMTP_HOST':'smtp.example.com','JOINNOW_MAIL_FROM':'noreply@example.com','JOINNOW_PUBLIC_URL':'http://unsafe.example.com'}):
            self.assertFalse(recovery.configuration('',False)['available'])

    def test_mail_preview_and_encrypted_smtp_contract(self):
        self.request();job=self.jobs[0]
        with tempfile.TemporaryDirectory(dir=self.temp.name) as directory:
            local=recovery.MailJob(job.recipient,job.url,'local',Path(directory))
            recovery.deliver(local)
            mail=BytesParser(policy=policy.default).parsebytes(next(Path(directory).glob('*.eml')).read_bytes())
            self.assertEqual(mail['To'],job.recipient)
            self.assertIn(job.url,mail.get_content())
            self.assertIn('30 分鐘',mail.get_content())
        smtp=MagicMock();smtp.__enter__.return_value=smtp
        env={'JOINNOW_MAIL_MODE':'smtp','JOINNOW_SMTP_HOST':'smtp.example.com','JOINNOW_SMTP_TLS':'starttls','JOINNOW_SMTP_PORT':'587','JOINNOW_SMTP_USER':'test','JOINNOW_SMTP_PASSWORD':'test-only','JOINNOW_MAIL_FROM':'noreply@example.com','JOINNOW_PUBLIC_URL':'https://join.example.com'}
        with patch.dict(os.environ,env),patch('recovery.smtplib.SMTP',return_value=smtp):
            self.assertTrue(recovery.configuration('',False)['available'])
            recovery.deliver(recovery.MailJob(job.recipient,job.url,'smtp',job.directory))
        smtp.starttls.assert_called_once();smtp.login.assert_called_once();smtp.send_message.assert_called_once()


if __name__=='__main__':unittest.main(verbosity=2)
