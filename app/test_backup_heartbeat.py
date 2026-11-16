import contextlib
import io
import unittest
from unittest.mock import patch
import backup_heartbeat

URL = 'https://hc-ping.com/11111111-2222-4333-8444-555555555555'


class Response:
    status = 200
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def read(self, limit): return b'OK\n'


class Opener:
    def __init__(self, failures=0): self.failures, self.requests = failures, []
    def open(self, request, timeout):
        self.requests.append((request, timeout))
        if len(self.requests) <= self.failures: raise OSError(URL)
        return Response()


class HeartbeatTests(unittest.TestCase):
    def test_absent_configuration_does_not_report_an_enabled_monitor_or_send(self):
        opener = Opener()
        result = backup_heartbeat.notify('', opener=opener)
        self.assertTrue(result['ok'])
        self.assertFalse(result['configured'])
        self.assertEqual(opener.requests, [])

    def test_only_exact_https_uuid_endpoint_is_accepted(self):
        for url in ['http://hc-ping.com/11111111-2222-4333-8444-555555555555',
                    URL + '/fail', URL + '?create=1', URL + '#fragment',
                    URL.replace('hc-ping.com', 'hc-ping.com.evil.invalid'),
                    URL.replace('hc-ping.com', 'user@hc-ping.com'),
                    URL.replace('hc-ping.com', 'hc-ping.com:443'), 'not a URL']:
            with self.subTest(url=url):
                opener = Opener()
                self.assertFalse(backup_heartbeat.notify(url, opener=opener)['ok'])
                self.assertEqual(opener.requests, [])

    def test_success_sends_no_payload_or_provider_credentials(self):
        opener = Opener()
        self.assertTrue(backup_heartbeat.notify(URL, opener=opener)['ok'])
        request, timeout = opener.requests[0]
        self.assertEqual(request.method, 'POST')
        self.assertEqual(request.data, b'')
        self.assertFalse(request.has_header('Authorization'))
        self.assertEqual(timeout, 10)

    def test_temporary_network_failure_retries_boundedly(self):
        opener, sleeps = Opener(2), []
        result = backup_heartbeat.notify(URL, opener=opener, sleep=sleeps.append)
        self.assertTrue(result['ok'])
        self.assertEqual(len(opener.requests), 3)
        self.assertEqual(sleeps, [1, 1])

    def test_failed_delivery_is_nonzero_and_does_not_print_url(self):
        output = io.StringIO()
        with patch.dict('os.environ', {'JOINNOW_BACKUP_PING_URL': URL}), patch('backup_heartbeat.notify', return_value={'ok': False, 'reason': 'independent_monitor_unavailable'}), contextlib.redirect_stdout(output):
            self.assertEqual(backup_heartbeat.main(), 1)
        self.assertNotIn(URL, output.getvalue())
        opener = Opener(99)
        self.assertFalse(backup_heartbeat.notify(URL, opener=opener, sleep=lambda _: None)['ok'])
        self.assertEqual(len(opener.requests), 3)

    def test_redirect_handler_refuses_to_forward_secret_ping_url(self):
        self.assertIsNone(backup_heartbeat.NoRedirect().redirect_request(None, None, 302, '', {}, 'https://example.invalid/'))


if __name__ == '__main__': unittest.main()
