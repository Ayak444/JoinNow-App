import json
import os
import unittest
from datetime import datetime, timezone, timedelta
from unittest.mock import patch, MagicMock
from drafting import draft, configuration, model_extract

NOW=datetime(2026,10,31,12,0,tzinfo=timezone(timedelta(hours=8)))


class DraftTests(unittest.TestCase):
    def setUp(self):
        self.env=patch.dict(os.environ,{'OPENAI_API_KEY':'','JOINNOW_AI_MODEL':''})
        self.env.start()
        self.addCleanup(self.env.stop)

    def test_tomorrow_badminton_missing_people(self):
        r=draft('明天晚上八點在逢甲附近打羽球，缺兩個人，希望有基本程度。',NOW)
        a=r['draft']
        self.assertEqual(a['start'],'2026-11-01T20:00:00+08:00')
        self.assertEqual(a['end'],'2026-11-01T22:00:00+08:00')
        self.assertEqual(a['deadline'],'2026-11-01T19:30:00+08:00')
        self.assertEqual(a['capacity'],3)
        self.assertEqual(a['category'],'運動健身')
        self.assertEqual(a['location'],'逢甲附近')
        self.assertIsNone(a['latitude'])
        self.assertTrue(any('暫' in n for n in r['notes']))

    def test_next_calendar_week_and_explicit_total(self):
        a=draft('下週六下午兩點在草悟道一起喝咖啡，總共四人。',NOW)['draft']
        self.assertEqual(a['start'],'2026-11-07T14:00:00+08:00')
        self.assertEqual(a['capacity'],4)
        self.assertEqual(a['location'],'草悟道')
        a=draft('明天20:00打羽球，目前兩人，缺三人',NOW)['draft']
        self.assertEqual(a['capacity'],5)

    def test_ambiguous_recruitment_requires_selection_and_defers_to_explicit_total(self):
        result=draft('明天晚上七點找三個人一起在逢甲附近吃火鍋',NOW)
        self.assertTrue(result['confirm_capacity'])
        self.assertIsNone(result['draft']['capacity'])
        self.assertEqual(result['capacity_choices'],[3,4])
        explicit=draft('找三個人一起打羽球，總共四人',NOW)
        self.assertFalse(explicit['confirm_capacity'])
        self.assertEqual(explicit['draft']['capacity'],4)

    def test_unknown_and_long_term_do_not_invent_time(self):
        r=draft('這學期線上找專題組員，缺三個人。',NOW)
        self.assertEqual(r['draft']['urgency'],'long')
        self.assertTrue(r['draft']['is_online'])
        self.assertIsNone(r['draft']['start'])
        self.assertIn('start',r['unresolved'])
        r=draft('想找一些夥伴一起做點有趣的事情',NOW)
        self.assertIsNone(r['draft']['capacity'])
        self.assertIsNone(r['draft']['category'])

    def test_explicit_end_and_midnight_range(self):
        r=draft('明天晚上八點到十一點半在逢甲打羽球，缺兩人',NOW)
        self.assertEqual(r['draft']['end'],'2026-11-01T23:30:00+08:00')
        self.assertFalse(any('開始後兩小時' in n for n in r['notes']))
        self.assertEqual(draft('明天晚上十點到凌晨一點玩桌遊缺兩人',NOW)['draft']['end'],'2026-11-02T01:00:00+08:00')

    def test_invalid_past_and_near_future(self):
        for text in ['今天早上八點打羽球缺兩人','2026/2/30晚上八點打羽球缺兩人','明天晚上25點打羽球缺兩人']:
            self.assertIsNone(draft(text,NOW)['draft']['start'])
        a=draft('今天12:01在逢甲打羽球缺兩人',NOW)['draft']
        self.assertLessEqual(a['deadline'],a['start'])
        for value in ['',None,[], 'a'*1001]:
            with self.assertRaises(ValueError): draft(value,NOW)

    def test_model_normalization_and_failure_fallback(self):
        with patch.dict(os.environ,{'OPENAI_API_KEY':'test-only','JOINNOW_AI_MODEL':'test-model'}):
            self.assertEqual(configuration()['mode'],'openai')
            with patch('drafting.model_extract',return_value={'title':'模型草稿','category':'錯誤類型','start':'bad','capacity':9000,'is_online':False}):
                r=draft('明天打羽球',NOW)
                self.assertEqual(r['mode'],'openai')
                self.assertIsNone(r['draft']['start'])
                self.assertIsNone(r['draft']['capacity'])
                self.assertIsNone(r['draft']['category'])
            with patch('drafting.model_extract',side_effect=TimeoutError):
                r=draft('明天晚上八點打羽球缺兩人',NOW)
                self.assertEqual(r['mode'],'local')
                self.assertTrue(any('改用本機' in n for n in r['notes']))

    def test_provider_contract_without_network(self):
        response=MagicMock()
        response.__enter__.return_value=response
        response.read.return_value=json.dumps({'status':'completed','output':[{'content':[{'type':'output_text','text':'{"title":"羽球"}'}]}]}).encode()
        with patch.dict(os.environ,{'OPENAI_API_KEY':'test-only','JOINNOW_AI_MODEL':'test-model'}),patch('drafting.urllib.request.urlopen',return_value=response) as call:
            self.assertEqual(model_extract('明天打羽球',NOW)['title'],'羽球')
            payload=json.loads(call.call_args.args[0].data)
            self.assertFalse(payload['store'])
            self.assertTrue(payload['text']['format']['strict'])
            self.assertEqual(call.call_args.kwargs['timeout'],15)


if __name__=='__main__': unittest.main(verbosity=2)
