import concurrent.futures
import json
import os
import time
import unittest
import urllib.request
import urllib.error
from unittest.mock import patch
import auth_guard
import server
import test_server as fixtures
Client=fixtures.Client

class AuthGuardTests(unittest.TestCase):
    setUpClass=classmethod(fixtures.JoinNowTests.setUpClass.__func__)
    tearDownClass=classmethod(fixtures.JoinNowTests.tearDownClass.__func__)
    setUp=fixtures.JoinNowTests.setUp
    def attempt(self,email='user1@example.com',password='incorrect!',headers=None):
        return Client(self.base).call('/login','POST',{'email':email,'password':password},headers=headers)
    def test_known_and_unknown_addresses_have_same_failure_protection(self):
        for email in ('user1@example.com','missing@example.com'):
            for n in range(5):
                code,data=self.attempt(email)
                self.assertEqual(code,401 if n<4 else 429,data)
                if n<4:self.assertEqual(data['error'],'電子郵件或密碼錯誤')
                else:self.assertEqual(data['scope'],'credential');self.assertGreater(data['retry_after'],0)
            self.assertEqual(self.attempt(email,password='TestPassword123!')[0],429)
        self.assertIsNotNone(self.member.call('/me')[1]['user'])
    def test_retry_after_header_and_deadline_not_extended(self):
        for _ in range(5):self.attempt()
        clock=time.time()
        request=urllib.request.Request(self.base+'/api/login',data=json.dumps({'email':'user1@example.com','password':'TestPassword123!'}).encode(),headers={'Content-Type':'application/json','X-JoinNow':'1'},method='POST')
        with patch('auth_guard.time.time',return_value=clock+100):
            try:urllib.request.urlopen(request);self.fail('expected throttle')
            except urllib.error.HTTPError as error:
                data=json.load(error);self.assertEqual(error.code,429);self.assertEqual(int(error.headers['Retry-After']),data['retry_after']);self.assertLessEqual(data['retry_after'],801)
        with patch('auth_guard.time.time',return_value=clock+901):self.assertEqual(self.attempt(password='TestPassword123!')[0],200)
    def test_failure_budget_survives_new_clients_and_initialization(self):
        for n in range(4):self.assertEqual(self.attempt()[0],401)
        server.initialize()
        headers={'Content-Type':'application/json','X-JoinNow':'1','X-Forwarded-For':'8.8.8.8','X-Real-IP':'9.9.9.9'}
        self.assertEqual(self.attempt(headers=headers)[0],429)
        self.assertEqual(self.attempt(password='TestPassword123!',headers=headers)[0],429)
    def test_success_clears_pair_failures_without_clearing_source_budget(self):
        for _ in range(4):self.assertEqual(self.attempt()[0],401)
        self.assertEqual(self.attempt(password='TestPassword123!')[0],200)
        for _ in range(4):self.assertEqual(self.attempt()[0],401)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT attempts FROM auth_limits WHERE bucket=?',(auth_guard.pair_key('user1@example.com','127.0.0.1'),)).fetchone()[0],4)
            self.assertEqual(db.execute("SELECT attempts FROM auth_limits WHERE bucket LIKE 'login-minute:%'").fetchone()[0],9)
    def test_malformed_fields_consume_source_admissions_before_hashing(self):
        with patch('server.password_matches') as matches:
            for _ in range(30):self.assertEqual(Client(self.base).call('/login','POST',{})[0],400)
            code,result=Client(self.base).call('/login','POST',{})
            self.assertEqual(code,429,result);self.assertEqual(result['scope'],'source');matches.assert_not_called()
        with patch('auth_guard.time.time',return_value=time.time()+61):self.assertEqual(self.attempt(password='TestPassword123!')[0],200)
    def test_long_source_window_prevents_repeated_bursts(self):
        clock=time.time()
        for batch in range(4):
            with patch('auth_guard.time.time',return_value=clock+batch*61):
                for n in range(30 if batch<3 else 10):self.assertEqual(Client(self.base).call('/login','POST',{})[0],400)
        with patch('auth_guard.time.time',return_value=clock+244):
            code,result=self.attempt(password='TestPassword123!');self.assertEqual(code,429,result);self.assertGreater(result['retry_after'],600)
    def test_registration_creation_limit_and_conflict_do_not_create_sessions(self):
        client=Client(self.base)
        for n in range(2):self.assertEqual(client.call('/register','POST',{'email':f'new{n}@example.com','name':'New','password':'TestPassword123!'})[0],200)
        code,data=client.call('/register','POST',{'email':'sixth@example.com','name':'New','password':'TestPassword123!'})
        self.assertEqual(code,429,data);self.assertEqual(data['action'],'register')
        with server.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM members').fetchone()[0],5)
    def test_duplicate_registration_is_generic_and_charges_attempts(self):
        client=Client(self.base)
        for _ in range(7):
            code,data=client.call('/register','POST',{'email':'USER1@example.com','name':'Other','password':'OtherPassword!'});self.assertEqual(code,409);self.assertNotIn('已註冊',data['error'])
        self.assertEqual(client.call('/register','POST',{'email':'valid@example.com','name':'New','password':'TestPassword123!'})[0],429)
        with server.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM members').fetchone()[0],3)
    def test_parallel_registration_does_not_exceed_creation_quota(self):
        with concurrent.futures.ThreadPoolExecutor(max_workers=5) as pool:
            results=list(pool.map(lambda n:Client(self.base).call('/register','POST',{'email':f'parallel{n}@example.com','name':'New','password':'TestPassword123!'})[0],range(5)))
        self.assertEqual(results.count(200),2);self.assertEqual(results.count(429),3)
    def test_parallel_login_failures_stop_at_five_hash_checks(self):
        actual=server.password_matches
        with patch('server.password_matches',wraps=actual) as matches:
            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:codes=list(pool.map(lambda _:self.attempt()[0],range(8)))
            self.assertEqual(codes.count(401),4);self.assertEqual(codes.count(429),4);self.assertEqual(matches.call_count,5)
    def test_unknown_login_uses_dummy_password_work(self):
        actual=server.password_matches
        with patch('server.password_matches',wraps=actual) as matches:
            self.assertEqual(self.attempt('missing@example.com')[0],401)
            self.assertEqual(matches.call_args.args[1],server.DUMMY_PASSWORD_HASH)
    def test_password_recovery_releases_credential_limit_but_keeps_source_counts(self):
        for _ in range(5):self.attempt()
        self.assertEqual(self.member.call('/security/password','POST',{'current_password':'TestPassword123!','new_password':'NewPassword123!','confirm_password':'NewPassword123!'})[0],200)
        self.assertEqual(self.attempt(password='NewPassword123!')[0],200)
        with server.connect() as db:self.assertEqual(db.execute("SELECT attempts FROM auth_limits WHERE bucket LIKE 'login-minute:%'").fetchone()[0],6)
    def test_counter_privacy_ipv6_grouping_and_registration_rollback(self):
        self.attempt('user1@example.com')
        with server.connect() as db:
            contents=str([tuple(row) for row in db.execute('SELECT * FROM auth_limits')]);self.assertNotIn('user1@example.com',contents);self.assertNotIn('127.0.0.1',contents);self.assertNotIn('incorrect!',contents)
        self.assertEqual(auth_guard.source('::ffff:192.0.2.1'),auth_guard.source('192.0.2.1'))
        self.assertEqual(auth_guard.source('2001:db8:abcd:1::1'),auth_guard.source('2001:db8:abcd:1::999'))
        with patch('server.session_manager.create',side_effect=RuntimeError('after registration mutation')):
            self.assertEqual(Client(self.base).call('/register','POST',{'email':'rollback@example.com','name':'New','password':'TestPassword123!'})[0],500)
        with server.connect() as db:self.assertIsNone(db.execute("SELECT id FROM members WHERE email='rollback@example.com'").fetchone());self.assertEqual(db.execute("SELECT attempts FROM auth_limits WHERE bucket LIKE 'register-created:%'").fetchone()[0],3)
    def test_reset_password_releases_blocked_login(self):
        for _ in range(5):self.attempt()
        jobs=[]
        with patch.dict(os.environ,{'JOINNOW_MAIL_MODE':'local'}),patch('recovery.enqueue',side_effect=lambda job:jobs.append(job) if job else None):
            self.assertEqual(self.member.call('/password-reset/request','POST',{'email':'user1@example.com'})[0],200)
            token=jobs[-1].url.split('=')[-1]
            self.assertEqual(Client(self.base).call('/password-reset/confirm','POST',{'token':token,'new_password':'Changed123!','confirm_password':'Changed123!'})[0],200)
        self.assertEqual(self.attempt(password='Changed123!')[0],200)
    def test_verified_email_change_clears_old_and_new_credential_limits(self):
        for email in ('user1@example.com','fresh@example.com'):
            for _ in range(5):self.attempt(email)
        jobs=[]
        with patch.dict(os.environ,{'JOINNOW_MAIL_MODE':'local'}),patch('recovery.enqueue',side_effect=lambda job:jobs.append(job) if job else None):
            self.assertEqual(self.member.call('/email/change/request','POST',{'current_password':'TestPassword123!','new_email':'fresh@example.com','confirm_email':'fresh@example.com'})[0],200)
            token=jobs[-1].url.split('=')[-1]
            self.assertEqual(Client(self.base).call('/email/confirm','POST',{'token':token,'purpose':'change'})[0],200)
        self.assertEqual(self.attempt('fresh@example.com',password='TestPassword123!')[0],200)

if __name__=='__main__':unittest.main(verbosity=2)
