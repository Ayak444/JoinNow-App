import json
import os
from datetime import datetime,timedelta,timezone
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch,MagicMock
import drafting
import service_env
import verify_services

NOW=datetime(2026,11,3,12,tzinfo=timezone(timedelta(hours=8)))
class GeminiTests(unittest.TestCase):
    def setUp(self):
        env=patch.dict(os.environ,{'JOINNOW_AI_PROVIDER':'gemini','GEMINI_API_KEY':'test-private-key','JOINNOW_GEMINI_MODEL':'gemini-3.1-flash-lite'},clear=True);env.start();self.addCleanup(env.stop)
    def response(self,payload):
        response=MagicMock();response.__enter__.return_value=response;response.read.return_value=json.dumps(payload).encode();return response
    def test_provider_does_not_use_openai_credentials(self):
        self.assertEqual(drafting.configuration()['mode'],'gemini');self.assertIn('Google Gemini',drafting.configuration()['disclosure'])
        os.environ.pop('GEMINI_API_KEY');os.environ.update(OPENAI_API_KEY='unrelated',JOINNOW_AI_MODEL='unrelated')
        self.assertEqual(drafting.configuration()['mode'],'local')
    def test_header_schema_and_bounded_response_contract(self):
        response=self.response({'candidates':[{'finishReason':'STOP','content':{'parts':[{'text':'{"title":"羽球"}'}]}}]})
        with patch('drafting.urllib.request.urlopen',return_value=response) as call:
            self.assertEqual(drafting.gemini_extract('明天打羽球',NOW)['title'],'羽球')
            request=call.call_args.args[0];body=json.loads(request.data)
            self.assertNotIn('test-private-key',request.full_url);self.assertEqual(request.get_header('X-goog-api-key'),'test-private-key')
            self.assertEqual(body['generationConfig']['responseMimeType'],'application/json');self.assertFalse(body['generationConfig']['responseJsonSchema']['additionalProperties'])
            self.assertEqual(call.call_args.kwargs['timeout'],15);response.read.assert_called_once_with(65537)
    def test_refusal_truncation_and_oversized_output_rejected(self):
        for payload in ({'promptFeedback':{'blockReason':'SAFETY'}},{'candidates':[{'finishReason':'MAX_TOKENS','content':{'parts':[{'text':'{}'}]}}]}):
            with patch('drafting.urllib.request.urlopen',return_value=self.response(payload)):
                with self.assertRaises(ValueError):drafting.gemini_extract('需求',NOW)
        response=self.response({});response.read.return_value=b'x'*65537
        with patch('drafting.urllib.request.urlopen',return_value=response):
            with self.assertRaises(ValueError):drafting.gemini_extract('需求',NOW)
    def test_normalization_and_failure_have_honest_modes(self):
        with patch('drafting.gemini_extract',return_value={'title':'羽球','category':'運動健身','missing_participants':2,'start':'2026-11-04T20:00:00+08:00'}),patch('drafting.model_extract') as other:
            result=drafting.draft('明天晚上八點打羽球缺兩人',NOW);self.assertEqual(result['mode'],'gemini');self.assertEqual(result['draft']['capacity'],3);other.assert_not_called()
        for response in (TimeoutError('private error'),['bad output']):
            with patch('drafting.gemini_extract',side_effect=response if isinstance(response,Exception) else None,return_value=response):
                result=drafting.draft('明天晚上八點打羽球缺兩人',NOW);self.assertEqual(result['mode'],'local');self.assertNotIn('private error',json.dumps(result))
    def test_guided_answers_override_conflicting_gemini_suggestions(self):
        answers={'title':'週末讀書會','category':'學習共創','start':'2026-11-08T15:00',
                 'location':'Discord','place_mode':'online','capacity':'4','text':'找三個人一起練英文。'}
        suggested={'title':'英文活動','category':'其他','start':'2026-11-04T20:00:00+08:00',
                   'location':'圖書館','is_online':False,'capacity':3,'missing_participants':3}
        with patch('drafting.gemini_extract',return_value=suggested) as provider:
            result=drafting.draft(None,NOW,answers=answers)
        self.assertEqual(result['mode'],'gemini')
        self.assertFalse(result['confirm_capacity'])
        self.assertEqual(result['unresolved'],[])
        fields=result['draft']
        self.assertEqual((fields['title'],fields['category'],fields['start'],fields['location']),
                         ('週末讀書會','學習共創','2026-11-08T15:00:00+08:00','Discord'))
        self.assertEqual((fields['capacity'],fields['is_online'],fields['description']),(4,True,answers['text']))
        self.assertIn('總名額：4 人（含發起人）',provider.call_args.args[0])
    def test_model_path_cannot_inject_url(self):
        os.environ['JOINNOW_GEMINI_MODEL']='bad/model?key=private'
        with patch('drafting.urllib.request.urlopen') as network:
            with self.assertRaises(ValueError):drafting.gemini_extract('需求',NOW)
            network.assert_not_called()
    def test_fallback_logs_only_safe_codes(self):
        import urllib.error,io
        error=urllib.error.HTTPError('https://private.example/secret-key',429,'private-key-in-message',{},io.BytesIO(b'private-response'))
        with patch('drafting.gemini_extract',side_effect=error),self.assertLogs('drafting',level='WARNING') as captured:
            result=drafting.draft('明天晚上八點打羽球缺兩人',NOW)
        output=' '.join(captured.output)
        self.assertIn('http_status=429',output);self.assertNotIn('private',output);self.assertEqual(result['mode'],'local')

    def test_env_loader_accepts_gemini_secret(self):
        with tempfile.TemporaryDirectory() as folder:
            file=Path(folder)/'.env';file.write_text("GEMINI_API_KEY='another-private-key'",encoding='utf-8');os.environ.pop('GEMINI_API_KEY');service_env.load(file);self.assertEqual(os.environ['GEMINI_API_KEY'],'another-private-key')
    def test_acceptance_rejects_local_fallback_and_restores_provider(self):
        os.environ['JOINNOW_AI_PROVIDER']='local'
        with patch('drafting.gemini_extract',side_effect=TimeoutError):result=verify_services.verify_ai('gemini')
        self.assertEqual(result['status'],'failed');self.assertFalse(result['checks']['real_provider_response']);self.assertEqual(os.environ['JOINNOW_AI_PROVIDER'],'local')
    def test_explicit_file_blank_key_blocks_ambient_credential(self):
        import contextlib
        import io
        with tempfile.TemporaryDirectory() as folder,contextlib.redirect_stdout(io.StringIO()):
            file=Path(folder)/'.env';file.write_text("JOINNOW_AI_PROVIDER=gemini\nGEMINI_API_KEY=''",encoding='utf-8');report=Path(folder)/'report.json'
            with patch('drafting.gemini_extract') as network:
                self.assertEqual(verify_services.main(['--env-file',str(file),'--gemini','--check-only','--output',str(report)]),2)
                self.assertEqual(json.loads(report.read_text())['gemini']['status'],'blocked');network.assert_not_called()
if __name__=='__main__':unittest.main()
