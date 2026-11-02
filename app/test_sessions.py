import json
import time
import unittest
from unittest.mock import patch
import server
import session_manager as manager
import test_server as fixtures
Client=fixtures.Client

class SessionTests(unittest.TestCase):
    setUpClass=classmethod(fixtures.JoinNowTests.setUpClass.__func__)
    tearDownClass=classmethod(fixtures.JoinNowTests.tearDownClass.__func__)
    setUp=fixtures.JoinNowTests.setUp
    def extra(self,email='user1@example.com',agent='Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0'):
        client=Client(self.base)
        self.assertEqual(client.call('/login','POST',{'email':email,'password':'TestPassword123!'},headers={'Content-Type':'application/json','X-JoinNow':'1','User-Agent':agent,'X-Forwarded-For':'1.2.3.4'})[0],200)
        return client
    def test_current_status_is_private_and_never_returns_token_hashes(self):
        self.assertEqual(Client(self.base).call('/sessions')[0],401)
        extra=self.extra();response=self.member.call('/sessions')[1]
        self.assertTrue(response['current']['current']);self.assertEqual(response['summary']['others'],1)
        row=response['items'][0];self.assertEqual(row['browser'],'Edge');self.assertEqual(row['system'],'Windows');self.assertEqual(row['network'],'本機連線')
        self.assertNotIn('token',json.dumps(response));self.assertNotIn('1.2.3.4',json.dumps(response))
        self.assertEqual(self.other.call('/sessions')[1]['items'],[])
        self.assertEqual(extra.call('/sessions')[1]['current']['id'],row['id'])
    def test_selected_revoke_preserves_current_and_other_member(self):
        extra=self.extra();third=self.extra()
        items=self.member.call('/sessions')[1]['items'];target=items[0]['id']
        code,result=self.member.call('/sessions/'+target+'/revoke','POST',{'current_password':'TestPassword123!'})
        self.assertEqual(code,200,result);self.assertEqual(result['revoked'],1)
        self.assertIsNotNone(self.member.call('/me')[1]['user']);self.assertIsNotNone(self.other.call('/me')[1]['user'])
        self.assertIsNone(third.call('/me')[1]['user']);self.assertIsNotNone(extra.call('/me')[1]['user'])
        history=self.member.call('/sessions?view=history')[1]['items']
        self.assertEqual(history[0]['end_reason'],'remote_logout');self.assertTrue(history[0]['ended_at'])
        self.assertEqual(self.member.call('/sessions/'+target+'/revoke','POST',{'current_password':'TestPassword123!'})[0],404)
    def test_bulk_revoke_is_owned_and_preserves_current(self):
        first=self.extra();second=self.extra();other=self.extra('user2@example.com')
        self.assertEqual(self.member.call('/sessions/revoke-others','POST',{'current_password':'wrong'})[0],400)
        self.assertIsNotNone(first.call('/me')[1]['user'])
        self.assertEqual(self.member.call('/sessions/revoke-others','POST',{'current_password':'TestPassword123!'})[1]['revoked'],2)
        self.assertIsNone(first.call('/me')[1]['user']);self.assertIsNone(second.call('/me')[1]['user']);self.assertIsNotNone(other.call('/me')[1]['user'])
        self.assertEqual(self.member.call('/sessions')[1]['summary']['active'],1)
        self.assertEqual(self.member.call('/sessions/revoke-others','POST',{'current_password':'TestPassword123!'})[1]['revoked'],0)
    def test_cannot_revoke_current_or_foreign_session(self):
        current=self.member.call('/sessions')[1]['current']['id'];foreign=self.other.call('/sessions')[1]['current']['id']
        self.assertEqual(self.member.call('/sessions/'+current+'/revoke','POST',{'current_password':'TestPassword123!'})[0],409)
        self.assertEqual(self.member.call('/sessions/'+foreign+'/revoke','POST',{'current_password':'TestPassword123!'})[0],404)
        self.assertEqual(Client(self.base).call('/sessions/revoke-others','POST',{'current_password':'TestPassword123!'})[0],401)
    def test_password_confirmation_is_rate_limited(self):
        extra=self.extra()
        for n in range(5):self.assertEqual(self.member.call('/sessions/revoke-others','POST',{'current_password':'wrong'})[0],400 if n<4 else 429)
        self.assertEqual(self.member.call('/sessions/revoke-others','POST',{'current_password':'TestPassword123!'})[0],429)
        self.assertIsNotNone(extra.call('/me')[1]['user'])
    def test_logout_and_password_rotation_keep_truthful_history(self):
        extra=self.extra();extra.call('/logout','POST',{})
        self.assertEqual(self.member.call('/sessions?view=history')[1]['items'][0]['end_reason'],'signed_out')
        self.member.call('/security/password','POST',{'current_password':'TestPassword123!','new_password':'Changed123!','confirm_password':'Changed123!'})
        response=self.member.call('/sessions')[1]
        self.assertEqual(response['current']['source'],'password_change')
        self.assertIn('password_changed',[r['end_reason'] for r in self.member.call('/sessions?view=history')[1]['items']])
    def test_expiry_and_pagination(self):
        for _ in range(23):
            client=self.extra();client.call('/logout','POST',{})
        first=self.member.call('/sessions?view=history')[1]
        self.assertEqual(len(first['items']),20);self.assertTrue(first['has_more'])
        second=self.member.call('/sessions?view=history&before='+str(first['next_cursor']))[1]
        self.assertEqual(len(second['items']),3);self.assertFalse(second['has_more'])
        self.assertFalse({r['id'] for r in first['items']} & {r['id'] for r in second['items']})
        expired=self.extra()
        uid=expired.call('/sessions')[1]['current']['id']
        with server.connect() as db:
            db.execute('UPDATE sessions SET expires=? WHERE token=(SELECT token_digest FROM session_records WHERE public_id=?)',(time.time()-1,uid))
            db.execute('UPDATE session_records SET expires=? WHERE public_id=?',(time.time()-1,uid))
        self.assertIsNone(expired.call('/me')[1]['user'])
        self.assertEqual(self.member.call('/sessions?view=history')[1]['items'][0]['end_reason'],'expired')
    def test_legacy_import_is_idempotent_without_fabricating_details(self):
        with server.connect() as db:db.execute('DELETE FROM session_records')
        server.initialize();server.initialize()
        info=self.member.call('/sessions')[1]['current']
        self.assertIsNone(info['created']);self.assertEqual(info['source'],'legacy');self.assertEqual(info['browser'],'未記錄')
        with server.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM sessions').fetchone()[0],db.execute('SELECT COUNT(*) FROM session_records').fetchone()[0])
    def test_revoke_failure_rolls_back_records_and_sessions(self):
        extra=self.extra();original=manager.terminate
        def fail(*args,**kwargs):original(*args,**kwargs);raise RuntimeError('after session deletion')
        with patch('session_manager.terminate',side_effect=fail):self.assertEqual(self.member.call('/sessions/revoke-others','POST',{'current_password':'TestPassword123!'})[0],500)
        self.assertIsNotNone(extra.call('/me')[1]['user']);self.assertEqual(self.member.call('/sessions')[1]['summary']['others'],1)
        self.assertEqual(self.member.call('/sessions?view=history')[1]['items'],[])
    def test_filters_and_private_client_summary(self):
        for query in ('view=bad','view=history&before=-1','before=zero'):
            self.assertEqual(self.member.call('/sessions?'+query)[0],400)
        self.assertEqual(manager.client_info('Mozilla/5.0 (iPhone) AppleWebKit Safari/1 Mobile','192.0.2.4'),('Safari','iOS','手機','192.0.*.*'))
        self.assertEqual(manager.client_info('bad <script>','2001:db8:1234:5678::1')[3],'2001:db8:1234::/48')

if __name__=='__main__':unittest.main(verbosity=2)
