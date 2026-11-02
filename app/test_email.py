import concurrent.futures
import os
import time
import unittest
from unittest.mock import patch
import server
import recovery
import email_account
from email import policy
from email.parser import BytesParser
from pathlib import Path
import tempfile
import subprocess
import sys
import test_server as fixtures
Client=fixtures.Client

class EmailTests(unittest.TestCase):
    setUpClass=classmethod(fixtures.JoinNowTests.setUpClass.__func__)
    tearDownClass=classmethod(fixtures.JoinNowTests.tearDownClass.__func__)
    def setUp(self):
        fixtures.JoinNowTests.setUp(self)
        env=patch.dict(os.environ,{'JOINNOW_MAIL_MODE':'local'});env.start();self.addCleanup(env.stop)
        self.jobs=[];delivery=patch('recovery.enqueue',side_effect=lambda job:self.jobs.append(job) if job else None);delivery.start();self.addCleanup(delivery.stop)
        self.anon=Client(self.base)
    def request(self,purpose='verify',target='new@example.com',client=None):
        body={} if purpose=='verify' else {'current_password':'TestPassword123!','new_email':target,'confirm_email':target}
        response=(client or self.member).call('/email/'+purpose+'/request','POST',body)
        self.assertEqual(response[0],200,response)
        return self.jobs[-1].url.split('=')[-1]
    def confirm(self,token,purpose='verify'):
        return self.anon.call('/email/confirm','POST',{'token':token,'purpose':purpose})
    def test_private_status_and_explicit_single_use_verification(self):
        self.assertEqual(self.anon.call('/email/status')[0],401)
        self.assertEqual(self.anon.call('/email/verify/request','POST',{})[0],401)
        before=self.other.call('/me')[1]['user']
        token=self.request()
        self.assertIsNone(self.member.call('/email/status')[1]['verified_at'])
        self.assertEqual(self.anon.call('/email/validate','POST',{'token':token,'purpose':'verify'})[0],200)
        self.assertIsNone(self.member.call('/email/status')[1]['verified_at'])
        self.assertEqual(self.confirm(token)[0],200)
        self.assertTrue(self.member.call('/email/status')[1]['verified_at'])
        self.assertEqual(self.confirm(token)[0],400)
        self.assertEqual(self.other.call('/me')[1]['user'],before)
        self.assertNotIn(token,str(self.member.call('/email/status')[1]))
    def test_resend_limits_and_replaces_previous_link(self):
        first=self.request()
        self.assertEqual(self.member.call('/email/verify/request','POST',{})[0],429)
        with patch('email_account.time.time',return_value=time.time()+61):second=self.request()
        self.assertNotEqual(first,second)
        self.assertEqual(self.confirm(first)[0],400)
        self.assertEqual(self.confirm(second)[0],200)
    def test_expiry_and_purpose_bound_tokens(self):
        token=self.request()
        self.assertEqual(self.confirm(token,'change')[0],400)
        self.assertEqual(self.anon.call('/password-reset/validate','POST',{'token':token})[0],400)
        with server.connect() as db:db.execute('UPDATE email_tokens SET expires=?',(time.time()-1,))
        self.assertEqual(self.confirm(token)[0],400)
    def test_change_requires_password_and_matching_new_address(self):
        body={'current_password':'TestPassword123!','new_email':'new@example.com','confirm_email':'new@example.com'}
        for change in ({'current_password':'wrong'},{'current_password':None},{'confirm_email':'other@example.com'},{'new_email':'bad','confirm_email':'bad'},{'new_email':'user1@example.com','confirm_email':'user1@example.com'},{'new_email':'user2@example.com','confirm_email':'user2@example.com'}):
            code,result=self.member.call('/email/change/request','POST',body|change)
            self.assertIn(code,(400,409),result)
        self.assertIsNone(self.member.call('/email/status')[1]['pending'])
        self.assertEqual(len(self.jobs),0)
    def test_pending_cancel_and_original_login_remains_valid(self):
        token=self.request('change')
        status=self.member.call('/email/status')[1]
        self.assertEqual(status['email'],'user1@example.com');self.assertEqual(status['pending']['target_email'],'new@example.com')
        login=Client(self.base);self.assertEqual(login.call('/login','POST',{'email':'user1@example.com','password':'TestPassword123!'})[0],200)
        self.assertEqual(self.other.call('/email/change/cancel','POST',{})[0],200)
        self.assertIsNotNone(self.member.call('/email/status')[1]['pending'])
        self.assertEqual(self.member.call('/email/change/cancel','POST',{})[0],200)
        self.assertEqual(self.confirm(token,'change')[0],400)
        self.assertIsNone(self.member.call('/email/status')[1]['pending'])
    def test_confirm_change_revokes_sessions_links_and_notifies_old_email(self):
        before=self.member.call('/me')[1]['user'];other=self.other.call('/me')[1]['user']
        self.member.call('/password-reset/request','POST',{'email':'user1@example.com'})
        verify=self.request();token=self.request('change','NEW@example.com')
        self.assertEqual(self.confirm(token,'change')[0],200)
        self.assertIsNone(self.member.call('/me')[1]['user'])
        self.assertEqual(self.member.call('/logout','POST',{})[0],200)
        self.assertEqual(self.other.call('/me')[1]['user'],other)
        self.assertEqual(self.confirm(verify)[0],400)
        self.assertEqual(self.jobs[-1].recipient,'user1@example.com');self.assertEqual(self.jobs[-1].url,'');self.assertIn('new@example.com',self.jobs[-1].body)
        self.assertEqual(self.anon.call('/login','POST',{'email':'user1@example.com','password':'TestPassword123!'})[0],401)
        self.assertEqual(self.anon.call('/login','POST',{'email':'NEW@example.com','password':'TestPassword123!'})[0],200)
        after=self.anon.call('/me')[1]['user'];self.assertEqual(after['id'],before['id']);self.assertEqual(after['preferences'],before['preferences']);self.assertTrue(after['email_verified_at'])
        with server.connect() as db:
            for table in ('email_tokens','password_reset_tokens'):self.assertEqual(db.execute(f'SELECT COUNT(*) FROM {table} WHERE member_id=?',(before['id'],)).fetchone()[0],0)
    def test_conflict_rechecked_at_confirmation(self):
        token=self.request('change')
        self.other.call('/register','POST',{'email':'new@example.com','name':'new','password':'TestPassword123!'})
        self.assertEqual(self.confirm(token,'change')[0],409)
        self.assertEqual(self.member.call('/me')[1]['user']['email'],'user1@example.com')
    def test_password_change_and_reset_invalidate_email_requests(self):
        token=self.request('change')
        self.assertEqual(self.member.call('/security/password','POST',{'current_password':'TestPassword123!','new_password':'NewPassword123!','confirm_password':'NewPassword123!'})[0],200)
        self.assertEqual(self.confirm(token,'change')[0],400)
        token=self.request(client=self.other)
        self.other.call('/password-reset/request','POST',{'email':'user2@example.com'})
        reset=self.jobs[-1].url.split('=')[-1]
        self.assertEqual(self.anon.call('/password-reset/confirm','POST',{'token':reset,'new_password':'NewPassword123!','confirm_password':'NewPassword123!'})[0],200)
        self.assertEqual(self.confirm(token)[0],400)
    def test_parallel_confirmation_has_only_one_winner(self):
        token=self.request('change')
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(lambda _:Client(self.base).call('/email/confirm','POST',{'token':token,'purpose':'change'})[0],range(2)))
        self.assertEqual(sorted(results),[200,400])
    def test_change_failure_rolls_back_identity_sessions_and_token(self):
        token=self.request('change');before=self.member.call('/me')[1]['user']
        with patch('email_account.recovery.MailJob',side_effect=RuntimeError('after mutation')):self.assertEqual(self.confirm(token,'change')[0],500)
        self.assertEqual(self.member.call('/me')[1]['user'],before)
        self.assertEqual(self.confirm(token,'change')[0],200)
    def test_current_password_throttle_and_disabled_mail(self):
        body={'current_password':'wrong','new_email':'new@example.com','confirm_email':'new@example.com'}
        for n in range(5):self.assertEqual(self.member.call('/email/change/request','POST',body)[0],400 if n<4 else 429)
        self.assertEqual(self.member.call('/email/change/request','POST',body|{'current_password':'TestPassword123!'})[0],429)
        with patch.dict(os.environ,{'JOINNOW_MAIL_MODE':'disabled'}):
            self.assertEqual(self.other.call('/email/verify/request','POST',{})[0],503)
            self.assertFalse(self.other.call('/email/status')[1]['mail_available'])
    def test_verification_mail_and_local_cli_type_filter(self):
        self.request();job=self.jobs[-1]
        with tempfile.TemporaryDirectory(dir=self.temp.name) as directory:
            delivery=recovery.MailJob(job.recipient,job.url,'local',Path(directory),job.subject,job.body)
            recovery.deliver(delivery)
            mail=BytesParser(policy=policy.default).parsebytes(next(Path(directory).glob('*.eml')).read_bytes())
            self.assertIn('驗證你的電子郵件',mail['Subject']);self.assertIn('按下頁面的確認按鈕',mail.get_content())
            result=subprocess.run([sys.executable,'-X','utf8',str(server.ROOT/'recovery.py'),'--directory',directory,'--kind','verify'],capture_output=True,text=True,encoding='utf-8')
            self.assertEqual(result.returncode,0,result.stderr);self.assertIn(job.url,result.stdout)

if __name__=='__main__':unittest.main(verbosity=2)
