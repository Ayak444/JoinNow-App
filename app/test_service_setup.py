import contextlib
import io
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import service_env
import verify_services

class ServiceSetupTests(unittest.TestCase):
    def test_literal_secret_and_environment_priority(self):
        with tempfile.TemporaryDirectory() as directory,patch.dict(os.environ,{'JOINNOW_AI_MODEL':'already-set'},clear=True):
            file=Path(directory)/'.env';file.write_text("OPENAI_API_KEY='private$#value'\nJOINNOW_AI_MODEL=file-value",encoding='utf-8');service_env.load(file)
            self.assertEqual(os.environ['OPENAI_API_KEY'],'private$#value');self.assertEqual(os.environ['JOINNOW_AI_MODEL'],'already-set')
    def test_invalid_file_does_not_apply_partial_secrets(self):
        with tempfile.TemporaryDirectory() as directory,patch.dict(os.environ,{},clear=True):
            file=Path(directory)/'.env';file.write_text('OPENAI_API_KEY=private\nPATH=unexpected',encoding='utf-8')
            with self.assertRaises(ValueError):service_env.load(file)
            self.assertNotIn('OPENAI_API_KEY',os.environ)
    def test_preflight_does_not_send_or_leak_secrets(self):
        env={'JOINNOW_MAIL_MODE':'smtp','JOINNOW_PUBLIC_URL':'https://join.example.com','JOINNOW_SMTP_HOST':'smtp.example.com','JOINNOW_MAIL_FROM':'JoinNow <mail@example.com>','OPENAI_API_KEY':'private-test-key','JOINNOW_AI_MODEL':'test-model'}
        with tempfile.TemporaryDirectory() as directory,patch.dict(os.environ,env,clear=True),patch('recovery.deliver') as mail,patch('drafting.draft') as ai,contextlib.redirect_stdout(io.StringIO()):
            output=Path(directory)/'report.json';self.assertEqual(verify_services.main(['--check-only','--output',str(output)]),0)
            report=output.read_text(encoding='utf-8');self.assertNotIn('private-test-key',report);self.assertEqual(json.loads(report)['preflight']['network_requests'],0);mail.assert_not_called();ai.assert_not_called()
    def test_missing_settings_are_blocked(self):
        with patch.dict(os.environ,{},clear=True):
            checks=verify_services.preflight();self.assertEqual(checks['smtp']['status'],'blocked');self.assertIn('OPENAI_API_KEY',checks['openai']['missing'])
    def test_relay_authentication_pair_and_invalid_sender(self):
        with patch.dict(os.environ,{'JOINNOW_MAIL_MODE':'smtp','JOINNOW_PUBLIC_URL':'https://example.com','JOINNOW_SMTP_HOST':'smtp.example.com','JOINNOW_MAIL_FROM':'invalid','JOINNOW_SMTP_USER':'user'},clear=True):
            smtp=verify_services.preflight()['smtp'];self.assertIn('JOINNOW_SMTP_PASSWORD',smtp['missing']);self.assertIn('JOINNOW_MAIL_FROM',smtp['invalid'])
    def test_delivery_errors_are_sanitized(self):
        import smtplib
        self.assertEqual(verify_services.failure(smtplib.SMTPAuthenticationError(535,b'private credential'))['reason'],'smtp_authentication_failed')
        self.assertNotIn('private',json.dumps(verify_services.failure(ValueError('private secret'))))
    def test_smtp_probe_can_precede_public_website(self):
        with patch.dict(os.environ,{'JOINNOW_MAIL_MODE':'smtp','JOINNOW_SMTP_HOST':'smtp.example.com','JOINNOW_MAIL_FROM':'sender@example.com'},clear=True):
            checks=verify_services.preflight();self.assertEqual(checks['smtp']['status'],'ready');self.assertEqual(checks['account_links']['status'],'blocked')
    def test_real_message_has_date_and_unique_identifier(self):
        import recovery
        from email.parser import BytesParser
        with tempfile.TemporaryDirectory() as directory,patch.dict(os.environ,{'JOINNOW_MAIL_FROM':'JoinNow <sender@example.com>'},clear=True):
            recovery.deliver(recovery.MailJob('recipient@example.com','','local',Path(directory),'Probe','Body'))
            message=BytesParser().parsebytes(next(Path(directory).glob('*.eml')).read_bytes())
            self.assertTrue(message['Date']);self.assertTrue(message['Message-ID'].endswith('@example.com>'))
if __name__=='__main__':unittest.main()
