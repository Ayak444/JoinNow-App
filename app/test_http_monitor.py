"""Real HTTP regression coverage for external HEAD monitoring."""
import unittest
import urllib.request
import urllib.error
from unittest.mock import patch,Mock
import server
import test_server as fixtures


class MonitorTests(unittest.TestCase):
    setUpClass=classmethod(fixtures.JoinNowTests.setUpClass.__func__)
    tearDownClass=classmethod(fixtures.JoinNowTests.tearDownClass.__func__)

    def request(self,path,method):
        req=urllib.request.Request(self.base+path,method=method,headers={'User-Agent':'Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)'})
        try:response=urllib.request.urlopen(req,timeout=10)
        except urllib.error.HTTPError as error:response=error
        with response:return response.status,response.headers,response.read()

    def test_disconnected_client_does_not_trigger_second_response(self):
        for error in (BrokenPipeError,ConnectionResetError,ConnectionAbortedError,TimeoutError):
            with self.subTest(error=error.__name__):
                handler=server.Handler.__new__(server.Handler)
                handler.path='/healthz';handler.command='GET';handler.close_connection=False
                handler.send_json=Mock(side_effect=error())
                handler.dispatch()
                self.assertTrue(handler.close_connection)
                handler.send_json.assert_called_once()

    def test_head_serves_same_static_headers_without_body(self):
        for path in ('/','/style.css','/favicon.ico','/favicon.svg'):
            with self.subTest(path=path):
                code,headers,body=self.request(path,'GET')
                head_code,head_headers,head_body=self.request(path,'HEAD')
                self.assertEqual((code,head_code),(200,200))
                self.assertEqual(head_body,b'')
                self.assertEqual(int(head_headers['Content-Length']),len(body))
                for name in ('Content-Type','Content-Security-Policy','Cache-Control','Referrer-Policy'):
                    self.assertEqual(head_headers[name],headers[name])

    def test_release_revision_is_allowlisted_and_head_supported(self):
        import json
        for value, expected in [('a'*40, 'a'*40), ('private-config-value', None)]:
            with patch.dict('os.environ', {'RENDER_GIT_COMMIT': value}):
                code, _, body = self.request('/versionz', 'GET')
                self.assertEqual((code, json.loads(body)), (200, {'service': 'JoinNow', 'revision': expected}))
                self.assertEqual(self.request('/versionz', 'HEAD')[2], b'')

    def test_share_preview_uses_public_status_only(self):
        import server
        from datetime import timedelta
        start=server.now()+timedelta(days=5)
        with server.connect() as db:
            uid=db.execute("INSERT INTO members(name,email,password) VALUES('Secret name','share@example.invalid','unused')").lastrowid
            aid=db.execute("""INSERT INTO activities(host_id,title,description,category,location,start,end,deadline,capacity,urgency)
                VALUES(?,?,?,?,?,?,?,?,?,?)""",(uid,'Private title','Private description','其他','Private location',
                start.isoformat(),(start+timedelta(hours=1)).isoformat(),(start-timedelta(hours=1)).isoformat(),4,'soon')).lastrowid
        path='/?activity='+str(aid)
        try:
            self.assertIn('開放報名',self.request(path,'GET')[2].decode())
            with server.connect() as db:db.execute("UPDATE activities SET status='CLOSED',cancelled_at=? WHERE id=?",(server.stamp(),aid))
            page=self.request(path,'GET')[2].decode()
            self.assertIn('活動已取消',page)
            self.assertNotIn('Private',page)
            self.assertNotIn('Secret name',page)
            self.assertEqual(self.request(path,'HEAD')[2],b'')
        finally:
            with server.connect() as db:
                db.execute('DELETE FROM activities WHERE id=?',(aid,))
                db.execute('DELETE FROM members WHERE id=?',(uid,))

    def test_head_health_preserves_success_and_failure(self):
        # The unit-test HTTP server does not run the production mail worker.
        with patch('server.operations.health',return_value={'ok':True}):
            for path in ('/healthz','/readyz'):
                self.assertEqual(self.request(path,'HEAD')[0],200)
                self.assertEqual(self.request(path,'HEAD')[2],b'')
        # Cloud HTTP probes report process health without waking an idle database.
        expected = 200 if server.database.postgres() else 503
        with patch('server.operations.health',return_value={'ok':False}):
            self.assertEqual(self.request('/readyz','HEAD')[0],expected)
        with patch('server.connect',side_effect=OSError('offline')):
            self.assertEqual(self.request('/healthz','HEAD')[0],expected)

    def test_head_errors_have_no_body_and_do_not_enter_api(self):
        code,headers,body=self.request('/not-a-page','HEAD')
        self.assertEqual((code,body),(404,b''))
        with patch('server.connect',side_effect=AssertionError('HEAD must not enter API transactions')):
            for path in ('/api/me','/api/logout','/api/email/confirm','/api/password-reset/confirm'):
                self.assertEqual(self.request(path,'HEAD')[0],405)
                self.assertEqual(self.request(path,'HEAD')[2],b'')


if __name__=='__main__':unittest.main()
