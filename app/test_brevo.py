import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch,MagicMock
import recovery
import verify_services

class BrevoTests(unittest.TestCase):
    def setUp(self):
        env=patch.dict(os.environ,{'JOINNOW_MAIL_MODE':'brevo','BREVO_API_KEY':'private-test-only','JOINNOW_MAIL_FROM':'JoinNow <sender@example.com>','JOINNOW_PUBLIC_URL':'https://join.example.com'},clear=True);env.start();self.addCleanup(env.stop)
    def job(self):return recovery.MailJob('owner@example.com','https://join.example.com/#reset-password=private-token','brevo',Path(tempfile.gettempdir()),'Test','Private body')
    def test_configuration_requires_key_and_public_https(self):
        self.assertEqual(recovery.configuration('',False)['mode'],'brevo')
        for key in ('BREVO_API_KEY','JOINNOW_PUBLIC_URL'):
            with patch.dict(os.environ,{key:''}):self.assertFalse(recovery.configuration('',False)['available'])
    def test_https_delivery_and_bounded_receipt(self):
        response=MagicMock();response.__enter__.return_value=response;response.status=201;response.read.return_value=b'{"messageId":"provider-receipt"}'
        with patch('recovery.urllib.request.urlopen',return_value=response) as call,patch('recovery.smtplib.SMTP') as smtp:
            recovery.deliver(self.job());request=call.call_args.args[0];body=json.loads(request.data)
            self.assertEqual(request.full_url,'https://api.brevo.com/v3/smtp/email');self.assertNotIn('private-test-only',request.full_url);self.assertEqual(request.get_header('Api-key'),'private-test-only')
            self.assertEqual(body['to'],[{'email':'owner@example.com'}]);self.assertEqual(body['sender']['email'],'sender@example.com');self.assertEqual(body['textContent'].strip(),'Private body');self.assertEqual(call.call_args.kwargs['timeout'],10);response.read.assert_called_once_with(4097);smtp.assert_not_called()
    def test_rejected_or_missing_receipt_never_counts_as_success(self):
        for status,body in ((200,b'{}'),(201,b'{}'),(201,b'x'*4097)):
            response=MagicMock();response.__enter__.return_value=response;response.status=status;response.read.return_value=body
            with patch('recovery.urllib.request.urlopen',return_value=response):
                with self.assertRaises(ValueError):recovery.deliver(self.job())
    def test_preflight_is_independent_from_smtp_ports(self):
        checks=verify_services.preflight();self.assertEqual(checks['brevo']['status'],'ready');self.assertEqual(checks['smtp']['status'],'blocked')
if __name__=='__main__':unittest.main()
