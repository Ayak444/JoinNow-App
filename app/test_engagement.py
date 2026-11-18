"""Isolated real HTTP feature acceptance; no live mail, AI or production database."""
from datetime import timedelta
from pathlib import Path
import concurrent.futures
import tempfile
import threading
import unittest
from unittest.mock import patch
import server
import engagement
import test_server as support


class EngagementTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original = server.DB_PATH
        cls.temp = tempfile.TemporaryDirectory()
        server.DB_PATH = Path(cls.temp.name) / 'features.sqlite3'
        server.initialize()
        cls.http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        cls.base = f'http://127.0.0.1:{cls.http.server_port}'
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown(); cls.http.server_close()
        server.DB_PATH = cls.original
        cls.temp.cleanup()

    def setUp(self):
        with server.connect() as db:
            for table in ('attendance','favorites','category_follows','waitlist_entries','mail_payloads' if server.database.postgres() else 'mail_jobs','notifications','participations','applications','activities','sessions','session_records','auth_limits','members'):
                db.execute('DELETE FROM ' + table)
        self.host, self.member, self.other, self.fourth = [support.Client(self.base) for _ in range(4)]
        for i, client in enumerate((self.host, self.member, self.other, self.fourth)):
            code, result = client.call('/register','POST',{'email':f'feature{i}@example.invalid','name':f'夥伴{i}','password':'FeatureTest2026!'})
            self.assertEqual(code,200,result)
        start = server.now() + timedelta(days=2)
        self.payload = {'title':'臺北行事曆測試','description':'一起，完成；好計畫。','category':'運動健身','location':'集合地點・入口 A',
                        'start':start.isoformat(),'end':(start+timedelta(hours=2)).isoformat(),'deadline':(start-timedelta(hours=1)).isoformat(),'capacity':2,'urgency':'soon'}
        self.aid = self.host.call('/activities','POST',self.payload)[1]['id']

    def detail(self,client=None): return (client or self.host).call(f'/activities/{self.aid}')[1]
    def fill(self):
        self.assertEqual(self.member.call(f'/activities/{self.aid}/apply','POST',{})[0],200)
        app = self.detail()['applications'][0]['id']
        self.assertEqual(self.host.call(f'/applications/{app}/review','POST',{'decision':'ACCEPTED'})[0],200)
        return self.detail(self.member)['my_participation']['id']
    def queue(self,client):
        code, result = client.call(f'/activities/{self.aid}/waitlist','POST',{'message':'想一起參加'})
        self.assertEqual(code,200,result)
        return result['id']
    def approve(self,wid): return self.host.call(f'/waitlist/{wid}/review','POST',{'decision':'APPROVED'})

    def test_attendance_filter_distinguishes_undocumented_absent_and_upcoming(self):
        pid = self.fill()

        def rows(client, attendance, extra=''):
            code, response = client.call(f'/dashboard?tab=participations&attendance={attendance}{extra}')
            self.assertEqual(code, 200, response)
            return response['items']

        self.assertEqual(rows(self.member, 'UNMARKED'), [])
        clock = server.now()
        past = {'start': clock-timedelta(hours=3), 'end': clock-timedelta(hours=1)}
        with server.connect() as db:
            db.execute('UPDATE activities SET start=?,end=? WHERE id=?',
                       (past['start'].isoformat(), past['end'].isoformat(), self.aid))
        self.assertEqual([row['id'] for row in rows(self.member, 'UNMARKED', '&status=ended')], [pid])
        self.assertEqual(rows(self.other, 'UNMARKED'), [])
        self.assertEqual(self.host.call(f'/participations/{pid}/attendance', 'POST', {'status':'ABSENT'})[0], 200)
        self.assertEqual(rows(self.member, 'UNMARKED'), [])
        self.assertEqual([row['id'] for row in rows(self.member, 'ABSENT')], [pid])
        self.assertEqual(rows(self.member, 'PRESENT'), [])
        self.assertEqual(self.member.call('/dashboard?tab=joined&attendance=ABSENT')[0], 400)
        code, response = self.member.call('/dashboard?tab=auto&page_size=1')
        self.assertEqual(code, 200)
        self.assertEqual(response['tab'], response['suggested_tab'])
        self.assertNotIn('joined', response)

    def test_calendar_permission_mime_timezone_location_link_and_revocation(self):
        anonymous = support.Client(self.base)
        self.assertEqual(anonymous.call(f'/activities/{self.aid}/calendar.ics')[0],401)
        self.assertEqual(self.other.call(f'/activities/{self.aid}/calendar.ics')[0],403)
        participation = self.fill()
        for client in (self.host,self.member):
            with client.opener.open(self.base+f'/api/activities/{self.aid}/calendar.ics') as response:
                self.assertEqual(response.headers.get_content_type(),'text/calendar')
                self.assertIn('.ics',response.headers['Content-Disposition'])
                self.assertEqual(response.headers['Cache-Control'],'no-store')
                body = response.read()
            self.assertTrue(body.endswith(b'\r\n'))
            self.assertNotIn(b'\n',body.replace(b'\r\n',b''))
            self.assertTrue(all(len(line)<=75 for line in body.split(b'\r\n')))
            text=body.decode().replace('\r\n ','')
            self.assertIn('DTSTART;TZID=Asia/Taipei:',text)
            self.assertIn('TZOFFSETTO:+0800',text)
            self.assertIn('LOCATION:集合地點・入口 A',text)
            self.assertIn(self.base+f'/?activity={self.aid}',text)
            self.assertNotIn('feature1@',text)
        self.member.call(f'/participations/{participation}/leave','POST',{})
        self.assertEqual(self.member.call(f'/activities/{self.aid}/calendar.ics')[0],403)

    def test_calendar_unicode_folding_escaping_midnight_and_stable_uid(self):
        a={'id':3,'title':'中文'*90+',;\\\nSUMMARY:injected','description':'line1\r\nline2','location':'A,B;C',
           'start':'2026-12-01T16:30:00+00:00','end':'2026-12-01T18:30:00+00:00'}
        first=engagement.calendar_file(a,'https://joinnow.example',server.now()).body
        text=first.decode().replace('\r\n ','')
        self.assertIn('DTSTART;TZID=Asia/Taipei:20261202T003000',text)
        self.assertIn('DTEND;TZID=Asia/Taipei:20261202T023000',text)
        self.assertEqual(text.count('\r\nSUMMARY:'),1)
        self.assertIn('LOCATION:A\\,B\\;C',text)
        self.assertIn('\\nSUMMARY:injected',text)
        self.assertTrue(all(len(line)<=75 for line in first.split(b'\r\n')))
        self.assertIn('UID:joinnow-activity-3@joinnow.example',text)

    def test_favorites_are_idempotent_private_paged_and_persistent(self):
        path=f'/activities/{self.aid}/favorite'
        for _ in range(2): self.assertEqual(self.member.call(path,'POST',{'saved':True})[0],200)
        self.assertTrue(self.detail(self.member)['saved']);self.assertFalse(self.detail(self.other)['saved'])
        data=self.member.call('/dashboard?tab=favorites&page_size=1')[1]
        self.assertEqual(data['pagination']['total'],1);self.assertEqual(data['items'][0]['activity_id'],self.aid)
        self.assertEqual(self.other.call('/dashboard?tab=favorites')[1]['pagination']['total'],0)
        self.assertEqual(self.member.call(path,'POST',{'saved':'true'})[0],400)
        self.member.call(path,'POST',{'saved':False});self.assertFalse(self.detail(self.member)['saved'])

    def test_following_is_private_and_new_publish_notifies_once(self):
        for _ in range(2):self.assertEqual(self.member.call('/follows','POST',{'category':'運動健身','following':True})[0],200)
        self.assertEqual(self.other.call('/follows')[1]['categories'],[])
        self.assertEqual(self.member.call('/follows')[1]['categories'],['運動健身'])
        self.host.call('/activities','POST',self.payload)
        notices=self.member.call('/notifications')[1]['notifications']
        self.assertEqual(len(notices),1);self.assertIn('追蹤',notices[0]['text'])
        self.member.call('/follows','POST',{'category':'運動健身','following':False})
        self.host.call('/activities','POST',self.payload)
        self.assertEqual(len(self.member.call('/notifications')[1]['notifications']),1)
        self.assertEqual(self.member.call('/follows','POST',{'category':'unknown','following':True})[0],400)

    def test_full_recruiting_activity_is_discoverable_for_waitlist(self):
        self.fill()
        items=self.other.call('/activities?open=1')[1]['activities']
        item=next(a for a in items if a['id']==self.aid)
        self.assertTrue(item['waitlist_available']);self.assertFalse(item['joinable'])

    def test_waitlist_review_offer_reservation_accept_and_history(self):
        self.assertEqual(self.other.call(f'/activities/{self.aid}/waitlist','POST',{})[0],409)
        participation=self.fill();wid=self.queue(self.other)
        self.assertEqual(self.other.call(f'/activities/{self.aid}/waitlist','POST',{})[0],409)
        self.assertEqual(self.fourth.call(f'/waitlist/{wid}/review','POST',{'decision':'APPROVED'})[0],403)
        self.assertEqual(self.approve(wid)[0],200)
        self.member.call(f'/participations/{participation}/leave','POST',{})
        offered=self.detail(self.other);self.assertEqual(offered['my_waitlist']['status'],'OFFERED')
        self.assertEqual(offered['remaining'],0);self.assertEqual(offered['reserved'],1)
        self.assertFalse(offered['can_download_calendar'])
        self.assertEqual(self.fourth.call(f'/activities/{self.aid}/apply','POST',{})[0],409)
        self.assertEqual(self.fourth.call(f'/waitlist/{wid}/accept','POST',{})[0],403)
        self.assertEqual(self.other.call(f'/waitlist/{wid}/accept','POST',{})[0],200)
        self.assertEqual(self.other.call(f'/waitlist/{wid}/accept','POST',{})[0],409)
        joined=self.detail(self.other);self.assertTrue(joined['can_download_calendar']);self.assertEqual(joined['confirmed'],2)
        self.assertEqual(self.other.call('/dashboard?tab=waitlist')[1]['items'][0]['status'],'JOINED')

    def test_approved_fifo_cancel_and_expiry_release_to_next(self):
        participation=self.fill();one=self.queue(self.other);two=self.queue(self.fourth)
        self.approve(one);self.approve(two)
        self.member.call(f'/participations/{participation}/leave','POST',{})
        self.assertEqual(self.detail(self.other)['my_waitlist']['status'],'OFFERED')
        self.assertEqual(self.detail(self.fourth)['my_waitlist']['status'],'APPROVED')
        with server.connect() as db:
            db.execute('UPDATE waitlist_entries SET offer_expires=? WHERE id=?',((server.now()-timedelta(seconds=1)).isoformat(timespec='seconds'),one))
            engagement.sync(db,self.aid,server.now(),server.notify)
        self.assertEqual(self.detail(self.other)['my_waitlist']['status'],'EXPIRED')
        self.assertEqual(self.detail(self.fourth)['my_waitlist']['status'],'OFFERED')
        self.assertEqual(self.fourth.call(f'/waitlist/{two}/cancel','POST',{})[0],200)
        self.assertEqual(self.detail()['remaining'],1)

    def test_close_and_reopen_preserve_order_completion_ends_queue(self):
        participation=self.fill();wid=self.queue(self.other);self.approve(wid)
        self.member.call(f'/participations/{participation}/leave','POST',{})
        self.host.call(f'/activities/{self.aid}','PATCH',{'status':'CLOSED'})
        self.assertEqual(self.detail(self.other)['my_waitlist']['status'],'APPROVED')
        self.host.call(f'/activities/{self.aid}','PATCH',{'status':'OPEN'})
        self.assertEqual(self.detail(self.other)['my_waitlist']['status'],'OFFERED')
        self.host.call(f'/activities/{self.aid}','PATCH',{'status':'COMPLETED'})
        self.assertEqual(self.detail(self.other)['my_waitlist']['status'],'EXPIRED')

    def test_capacity_change_respects_reserved_offer_and_promotes(self):
        self.fill();wid=self.queue(self.other);self.approve(wid)
        self.assertEqual(self.host.call(f'/activities/{self.aid}','PATCH',{**self.payload,'capacity':3})[0],200)
        self.assertEqual(self.detail()['reserved'],1)
        self.assertEqual(self.host.call(f'/activities/{self.aid}','PATCH',self.payload)[0],409)

    def test_simultaneous_offer_accept_never_overbooks(self):
        participation=self.fill();wid=self.queue(self.other);self.approve(wid)
        self.member.call(f'/participations/{participation}/leave','POST',{})
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            codes=list(pool.map(lambda _:self.other.call(f'/waitlist/{wid}/accept','POST',{})[0],range(2)))
        self.assertEqual(sorted(codes),[200,409]);self.assertEqual(self.detail()['confirmed'],2)

    def test_attendance_host_only_time_guard_private_and_editable(self):
        participation=self.fill();path=f'/participations/{participation}/attendance'
        self.assertEqual(self.other.call(path,'POST',{'status':'PRESENT'})[0],403)
        self.assertEqual(self.host.call(path,'POST',{'status':'PRESENT'})[0],409)
        with server.connect() as db:
            db.execute('UPDATE activities SET start=?,end=? WHERE id=?',((server.now()-timedelta(hours=1)).isoformat(),(server.now()+timedelta(hours=1)).isoformat(),self.aid))
        for status in ('PRESENT','ABSENT','UNMARKED','PRESENT'):
            self.assertEqual(self.host.call(path,'POST',{'status':status})[0],200)
        self.assertEqual(self.detail(self.member)['my_attendance']['status'],'PRESENT')
        stranger=self.detail(self.other);self.assertNotIn('my_attendance',stranger);self.assertNotIn('participations',stranger)
        self.assertEqual(self.member.call('/dashboard?tab=participations')[1]['items'][0]['attendance_status'],'PRESENT')
        self.host.call(f'/activities/{self.aid}','PATCH',{'status':'COMPLETED'})
        self.assertEqual(self.host.call(path,'POST',{'status':'ABSENT'})[0],200)


if __name__=='__main__': unittest.main()
