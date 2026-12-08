"""SRS regression tests; isolated temporary database, real HTTP requests."""
import concurrent.futures
from urllib.parse import urlencode
from datetime import timedelta
import http.cookiejar
import json
from pathlib import Path
import sqlite3
import tempfile
import threading
import unittest
from uuid import uuid4
from unittest.mock import patch
import urllib.error
import urllib.request
from urllib.parse import quote

import server
from matching import haversine, locate


class Client:
    def __init__(self, base):
        self.base = base
        self.opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def call(self, path, method='GET', data=None, headers=None):
        request = urllib.request.Request(self.base + '/api' + quote(path, safe='/?=&%:+'),
            data=json.dumps(data).encode() if data is not None else None,
            headers=headers if headers is not None else {'Content-Type': 'application/json', 'X-JoinNow': '1'}, method=method)
        try:
            with self.opener.open(request) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)


class JoinNowTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(dir=Path(__file__).parent)
        server.DB_PATH = Path(cls.temp.name) / 'test.sqlite3'
        server.initialize()
        cls.http = server.ThreadingHTTPServer(('127.0.0.1', 0), server.Handler)
        cls.base = f'http://127.0.0.1:{cls.http.server_port}'
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.http.shutdown()
        cls.http.server_close()
        cls.temp.cleanup()

    def setUp(self):
        with server.connect() as db:
            for table in ('moderation_audit','moderation_cases','moderation_policy','mail_jobs','maintenance_state','auth_limits', 'email_tokens', 'password_reset_tokens', 'password_reset_limits', 'password_attempts', 'notifications', 'participations', 'applications', 'activities', 'sessions', 'members'):
                db.execute('DELETE FROM ' + table)
        self.host, self.member, self.other = [Client(self.base) for _ in range(3)]
        for i, client in enumerate((self.host, self.member, self.other)):
            code, result = client.call('/register', 'POST', {'email': f'user{i}@example.com', 'name': f'Member{i}', 'password': 'TestPassword123!'})
            self.assertEqual(code, 200, result)
        start = server.now() + timedelta(days=1)
        self.payload = {'title': '羽球測試', 'description': '回歸案例', 'category': '運動健身',
                        'start': start.isoformat(), 'end': (start + timedelta(hours=2)).isoformat(),
                        'deadline': (start - timedelta(hours=1)).isoformat(), 'location': '逢甲', 'capacity': 2, 'urgency': 'urgent'}
        code, result = self.host.call('/activities', 'POST', self.payload)
        self.assertEqual(code, 200, result)
        self.id = result['id']

    def apply(self, client):
        code, result = client.call(f'/activities/{self.id}/apply', 'POST', {'message': '想加入'})
        self.assertEqual(code, 200, result)
        return client.call('/dashboard')[1]['applications'][0]['id']

    def review(self, application_id, decision='ACCEPTED'):
        return self.host.call(f'/applications/{application_id}/review', 'POST', {'decision': decision})

    def test_place_catalog_distinguishes_district_centers_from_landmarks(self):
        status, catalog = Client(self.base).call('/places')
        self.assertEqual(status, 200)
        districts = {(point['county'], point['district']): point for point in catalog['districts']}
        self.assertEqual(len(districts), 368)
        self.assertEqual(len({county for county, _ in districts}), 22)
        taichung = {district for county, district in districts if county == '臺中市'}
        self.assertEqual(len(taichung), 29)
        self.assertTrue({'中區', '北區', '西區', '西屯區'} <= taichung)
        self.assertTrue(all((place['county'], place['district']) in districts for place in catalog['places']))
        points = {place['id']: place for place in catalog['places']}
        self.assertEqual(points['fengchia']['district'], '西屯區')
        self.assertEqual(points['science-museum']['district'], '北區')
        self.assertEqual(points['nantou']['kind'], 'area')

    def test_saved_places_are_private_bounded_and_preserved_on_profile_update(self):
        visitor = Client(self.base)
        self.assertEqual(visitor.call('/saved-places')[0], 401)
        points = visitor.call('/places')[1]['places']
        self.assertEqual(len({place['county'] for place in points}), 22)
        first = {'name':'台北集合點','latitude':25.03,'longitude':121.56}
        status,result = self.host.call('/saved-places','POST',first)
        self.assertEqual(status,200,result)
        identifier = result['places'][0]['id']
        self.assertEqual(self.member.call('/saved-places')[1]['places'], [])
        self.assertEqual(self.member.call('/saved-places/'+identifier+'/remove','POST',{})[0],200)
        code,result = self.host.call('/profile','PATCH',{'name':'Changed','preferences':{'max_distance':8}})
        self.assertEqual(code,200,result)
        self.assertEqual(result['user']['saved_places'][0]['id'],identifier)
        for n in range(9):
            self.assertEqual(self.host.call('/saved-places','POST',first | {'name':f'集合點 {n}'})[0],200)
        self.assertEqual(self.host.call('/saved-places','POST',first)[0],409)
        self.assertEqual(self.host.call('/saved-places','POST',first | {'latitude':100})[0],400)
        self.assertEqual(len(self.host.call('/saved-places')[1]['places']),10)
        self.assertEqual(len(self.host.call('/saved-places/'+identifier+'/remove','POST',{})[1]['places']),9)

    def test_password_confirmation_mismatch_cannot_create_account(self):
        client = Client(self.base)
        fields = {'email':'confirm-password@example.test','name':'Fixture','password':'ValidPassword123!'}
        self.assertEqual(client.call('/register','POST',fields | {'confirm_password':'Different123!'})[0],400)
        self.assertIsNone(client.call('/me')[1]['user'])
        self.assertEqual(client.call('/register','POST',fields | {'confirm_password':fields['password']})[0],200)

    def test_account_export_is_member_scoped_and_contains_no_credentials(self):
        self.assertEqual(Client(self.base).call('/account/export')[0], 401)
        guest_data = self.member.call('/account/export?member_id=1')[1]
        self.assertEqual(guest_data['profile']['name'], 'Member1')
        self.assertEqual(guest_data['activities'], [])
        self.assertEqual(guest_data['participations'], [])
        code, exported = self.host.call('/account/export')
        self.assertEqual(code, 200, exported)
        self.assertEqual(exported['profile']['email'], 'user0@example.com')
        self.assertEqual([row['id'] for row in exported['activities']], [self.id])
        self.assertEqual([row['activity_id'] for row in exported['participations']], [self.id])
        self.assertEqual(set(exported['profile']), {'name','email','bio','email_verified_at'})
        self.assertNotIn('user1@example.com', json.dumps(exported))
        self.assertIn('notification_preferences', exported)

    def test_host_review_shortcut_is_paged_private_and_composable(self):
        application=self.apply(self.member)
        code,result=self.host.call('/dashboard?tab=hosted&status=needs_review&page_size=1&q=羽球')
        self.assertEqual(code,200,result)
        self.assertEqual(result['pagination']['total'],1)
        self.assertEqual(result['items'][0]['id'],self.id)
        self.assertEqual(self.other.call('/dashboard?tab=hosted&status=needs_review')[1]['pagination']['total'],0)
        self.assertEqual(self.host.call('/dashboard?tab=joined&status=needs_review')[0],400)
        self.assertEqual(self.host.call('/dashboard?tab=hosted&status=needs_review&q=找不到')[1]['items'],[])
        self.review(application)
        self.assertEqual(self.host.call('/dashboard?tab=hosted&status=needs_review')[1]['pagination']['total'],0)

    def test_explicit_waitlist_refresh_is_private_and_expires_once(self):
        self.review(self.apply(self.member))
        self.assertEqual(self.other.call(f'/activities/{self.id}/waitlist/refresh','POST',{})[0],403)
        code,queued=self.other.call(f'/activities/{self.id}/waitlist','POST',{})
        self.assertEqual(code,200,queued)
        self.host.call(f'/waitlist/{queued['id']}/review','POST',{'decision':'APPROVED'})
        pid=self.member.call(f'/activities/{self.id}')[1]['my_participation']['id']
        self.member.call(f'/participations/{pid}/leave','POST',{})
        with server.connect() as db:
            db.execute('UPDATE waitlist_entries SET offer_expires=? WHERE id=?',((server.now()-timedelta(seconds=1)).isoformat(timespec='seconds'),queued['id']))
        self.assertEqual(Client(self.base).call(f'/activities/{self.id}/waitlist/refresh','POST',{})[0],401)
        self.assertEqual(self.other.call(f'/activities/{self.id}/waitlist/refresh','POST',{})[0],200)
        detail=self.other.call(f'/activities/{self.id}')[1]
        self.assertEqual(detail['my_waitlist']['status'],'EXPIRED')
        self.assertEqual(detail['remaining'],1)
        with server.connect() as db:before=db.execute('SELECT COUNT(*) FROM notifications').fetchone()[0]
        self.other.call(f'/activities/{self.id}/waitlist/refresh','POST',{})
        self.host.call(f'/activities/{self.id}/waitlist/refresh','POST',{})
        with server.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM notifications').fetchone()[0],before)
        self.assertEqual(self.other.call(f'/activities/{self.id}/apply','POST',{})[0],200)

    def test_authentication_and_privacy(self):
        anonymous = Client(self.base)
        self.assertEqual(anonymous.call('/activities', 'POST', self.payload)[0], 401)
        self.assertEqual(self.member.call(f'/activities/{self.id}', 'PATCH', {'status': 'CLOSED'})[0], 403)
        self.assertEqual(anonymous.call('/login', 'POST', {'email': 'user0@example.com', 'password': 'incorrect'})[0], 401)
        self.assertEqual(anonymous.call('/login', 'POST', {'email': 'user0@example.com', 'password': 'TestPassword123!'})[0], 200)
        j = self.apply(self.member)
        self.assertEqual(self.other.call(f'/applications/{j}/review', 'POST', {'decision': 'ACCEPTED'})[0], 403)
        self.assertNotIn('applications', self.other.call(f'/activities/{self.id}')[1])
        self.assertEqual(self.other.call('/notifications')[1]['notifications'], [])
        self.assertNotIn('password', self.host.call('/me')[1]['user'])
        with server.connect() as db:
            self.assertNotIn('TestPassword', db.execute('SELECT password FROM members LIMIT 1').fetchone()[0])
        self.assertEqual(self.host.call('/logout', 'POST', {})[0], 200)
        self.assertIsNone(self.host.call('/me')[1]['user'])

    def test_pending_duplicate_rejection_and_leave_history(self):
        j = self.apply(self.member)
        self.assertEqual(self.member.call(f'/activities/{self.id}/apply', 'POST', {})[0], 409)
        self.assertEqual(self.host.call(f'/activities/{self.id}')[1]['confirmed'], 1)
        self.assertEqual(self.review(j)[0], 200)
        self.assertEqual(self.review(j)[0], 409)
        self.assertEqual(self.other.call(f'/activities/{self.id}/apply', 'POST', {})[0], 409)
        a = self.member.call(f'/activities/{self.id}')[1]
        p = a['my_participation']['id']
        self.assertEqual(self.other.call(f'/participations/{p}/leave', 'POST', {})[0], 403)
        self.assertEqual(self.member.call(f'/participations/{p}/leave', 'POST', {})[0], 200)
        self.assertEqual(self.member.call('/dashboard')[1]['participations'][0]['status'], 'LEFT')
        self.assertEqual(self.host.call(f'/activities/{self.id}')[1]['remaining'], 1)
        j = self.apply(self.other)
        self.assertEqual(self.review(j, 'REJECTED')[0], 200)
        self.assertEqual(self.host.call(f'/activities/{self.id}')[1]['confirmed'], 1)
        self.assertEqual(self.other.call('/dashboard')[1]['applications'][0]['status'], 'REJECTED')

    def test_last_seat_parallel_approval(self):
        applications = [self.apply(c) for c in (self.member, self.other)]
        # Separate HTTP clients share the host's session cookie, as two browser tabs would.
        second_host = Client(self.base)
        second_host.call('/login', 'POST', {'email': 'user0@example.com', 'password': 'TestPassword123!'})
        def approve(pair):
            client, application_id = pair
            return client.call(f'/applications/{application_id}/review', 'POST', {'decision': 'ACCEPTED'})[0]
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            codes = list(pool.map(approve, zip((self.host, second_host), applications)))
        self.assertEqual(sorted(codes), [200, 409])
        a = self.host.call(f'/activities/{self.id}')[1]
        self.assertEqual(a['confirmed'], 2)
        self.assertEqual(sorted(j['status'] for j in a['applications']), ['ACCEPTED', 'PENDING'])

    def test_deadline_rechecked_at_approval(self):
        j = self.apply(self.member)
        with server.connect() as db:
            db.execute('UPDATE activities SET deadline=? WHERE id=?', ((server.now() - timedelta(seconds=1)).isoformat(), self.id))
        self.assertEqual(self.review(j)[0], 409)
        self.assertEqual(self.other.call(f'/activities/{self.id}/apply', 'POST', {})[0], 409)
        a = self.host.call(f'/activities/{self.id}')[1]
        self.assertEqual(a['confirmed'], 1)
        self.assertEqual(a['applications'][0]['status'], 'PENDING')

    def test_approval_rolls_back_when_notification_fails(self):
        j = self.apply(self.member)
        with server.connect() as db:
            if __import__('database').postgres():
                db.execute("CREATE FUNCTION fail_notice_fn() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'injected failure' USING ERRCODE='23514'; END $$")
                db.execute('CREATE TRIGGER fail_notice BEFORE INSERT ON notifications FOR EACH ROW EXECUTE FUNCTION fail_notice_fn()')
            else:db.execute("CREATE TRIGGER fail_notice BEFORE INSERT ON notifications BEGIN SELECT RAISE(ABORT,'injected failure'); END")
        try:
            self.assertEqual(self.review(j)[0], 409)
            a = self.host.call(f'/activities/{self.id}')[1]
            self.assertEqual(a['confirmed'], 1)
            self.assertEqual(a['applications'][0]['status'], 'PENDING')
        finally:
            with server.connect() as db:
                if __import__('database').postgres():
                    db.execute('DROP TRIGGER fail_notice ON notifications');db.execute('DROP FUNCTION fail_notice_fn()')
                else:db.execute('DROP TRIGGER fail_notice')

    def test_weekly_availability_matches_full_activity_before_pagination(self):
        now = server.now()
        monday = (now + timedelta(days=7-now.weekday())).replace(hour=23, minute=30, second=0, microsecond=0)
        slots = [{'day': 0, 'start': '22:00', 'end': '02:00'}]
        self.assertEqual(Client(self.base).call('/activities?weekly_available=1')[0],401)
        self.assertEqual(self.member.call('/profile','PATCH',{'name':'Member1','preferences':{'weekly_availability':[{'day': 0, 'start': '18:00', 'end': '18:00'}]}})[0],400)
        self.assertEqual(self.member.call('/profile','PATCH',{'name':'Member1','preferences':{'weekly_availability':slots}})[1]['user']['preferences']['weekly_availability'],slots)
        self.assertEqual(self.member.call('/profile','PATCH',{'name':'Updated'})[1]['user']['preferences']['weekly_availability'],slots)
        def publish(start, duration):
            code,item=self.host.call('/activities','POST', self.payload | {'title':'每週夜間驗收','start':start.isoformat(),
                'end':(start+timedelta(minutes=duration)).isoformat(),'deadline':(start-timedelta(hours=1)).isoformat()})
            self.assertEqual(code,200,item)
            return item['id']
        first=publish(monday,120)
        second=publish(monday+timedelta(days=7,hours=1),60)
        publish(monday+timedelta(hours=1),120)
        for page, expected in ((1,first),(2,second)):
            result=self.member.call(f'/activities?weekly_available=1&q=每週夜間驗收&page_size=1&page={page}')[1]
            self.assertEqual(result['pagination']['total'],2)
            self.assertEqual([item['id'] for item in result['activities']],[expected])
        self.assertEqual(self.member.call('/profile','PATCH',{'name':'Updated','preferences':{'weekly_availability':[]}})[0],200)
        self.assertEqual(self.member.call('/activities?weekly_available=1')[1]['activities'],[])

    def test_arrival_status_is_an_activity_chat_message_and_updates_host_summary(self):
        path=f'/activities/{self.id}/chat'
        self.review(self.apply(self.member))
        report={'arrival_status':'ON_WAY','request_id':str(uuid4())}
        self.assertEqual(self.other.call(path,'POST',report)[0],403)
        code, sent=self.member.call(path,'POST',report)
        self.assertEqual(code,200,sent)
        self.assertEqual(self.member.call(path,'POST',report)[1]['id'],sent['id'])
        self.assertEqual(self.member.call(path,'POST',report | {'arrival_status':'LATE','request_id':str(uuid4())})[0],200)
        self.assertEqual([item['body'] for item in self.host.call(path)[1]['messages']],['集合回報：已出發','集合回報：晚到 10 分鐘'])
        hosted=self.host.call('/dashboard?tab=hosted')[1]['items'][0]
        self.assertEqual([(item['name'],item['status']) for item in hosted['arrival_reports']],[('Member1','LATE')])
        self.host.call(f'/activities/{self.id}','PATCH',self.payload | {'location':'改到第二集合點'})
        self.assertEqual(self.host.call('/dashboard?tab=hosted')[1]['items'][0]['arrival_reports'],[])
        self.assertEqual(len(self.host.call(path)[1]['messages']),2)
        self.assertEqual(self.member.call(path,'POST',report)[0],409)

    def test_activity_fee_is_public_optional_and_kept_by_older_edits(self):
        path = f'/activities/{self.id}'
        self.assertIsNone(self.member.call(path)[1]['fee_per_person'])
        for invalid in (-1, 12.5, True, '120', 1000001):
            self.assertEqual(self.host.call('/activities', 'POST', self.payload | {'fee_per_person': invalid})[0], 400)
        paid = self.payload | {'fee_per_person': 120}
        self.assertEqual(self.member.call(path, 'PATCH', paid)[0], 403)
        self.assertEqual(self.host.call(path, 'PATCH', paid)[1]['fee_per_person'], 120)
        self.assertEqual(self.member.call(path)[1]['fee_per_person'], 120)
        self.assertEqual(self.member.call('/activities')[1]['activities'][0]['fee_per_person'], 120)
        self.assertEqual(self.host.call(path, 'PATCH', self.payload)[1]['fee_per_person'], 120)
        self.assertEqual(self.host.call(path+'/copy', 'POST', self.payload | {'copy_confirmed': True})[1]['fee_per_person'], 120)
        self.assertEqual(self.host.call(path, 'PATCH', self.payload | {'fee_per_person': 0})[1]['fee_per_person'], 0)
        self.assertIsNone(self.host.call(path, 'PATCH', self.payload | {'fee_per_person': None})[1]['fee_per_person'])

    def test_validation_capacity_search_profile(self):
        for patch in ({'capacity': 0}, {'capacity': 2.5}, {'end': self.payload['start']}, {'deadline': self.payload['end']}, {'urgency': 'invalid'}):
            self.assertEqual(self.host.call('/activities', 'POST', self.payload | patch)[0], 400)
        self.assertEqual(len(self.host.call('/activities?q=逢甲&category=運動健身&open=1')[1]['activities']), 1)
        self.assertEqual(self.host.call('/activities?category=學習共創')[1]['activities'], [])
        self.assertEqual(self.host.call('/activities?min_remaining=2')[1]['activities'], [])
        self.assertEqual(self.host.call('/activities?from='+ (server.now()+timedelta(days=3)).isoformat().replace('+','%2B'))[1]['activities'], [])
        self.assertEqual(self.member.call('/profile', 'PATCH', {'name': 'New Name', 'preferences': {'categories': ['運動健身'], 'max_distance': 5}})[0], 200)
        self.assertEqual(self.member.call('/me')[1]['user']['name'], 'New Name')
        self.assertEqual(self.member.call('/profile', 'PATCH', {'name': 'Name', 'preferences': {'from': self.payload['end'], 'to': self.payload['start']}})[0], 400)
        self.review(self.apply(self.member))
        third = Client(self.base)
        third.call('/register', 'POST', {'email': 'third@example.com', 'name': 'Third', 'password': 'TestPassword123!'})
        enlarged = self.payload | {'capacity': 3}
        self.assertEqual(self.host.call(f'/activities/{self.id}', 'PATCH', enlarged)[0], 200)
        self.review(self.apply(third))
        self.assertEqual(self.host.call(f'/activities/{self.id}', 'PATCH', self.payload)[0], 409)

    def test_closed_completed_and_host_removal(self):
        self.review(self.apply(self.member))
        a = self.host.call(f'/activities/{self.id}')[1]
        host_p = next(p for p in a['participations'] if p['role'] == 'HOST')
        member_p = next(p for p in a['participations'] if p['role'] != 'HOST')
        self.assertEqual(self.host.call(f'/participations/{host_p["id"]}/leave', 'POST', {})[0], 409)
        self.assertEqual(self.host.call(f'/participations/{member_p["id"]}/leave', 'POST', {})[0], 200)
        self.assertEqual(self.member.call('/dashboard')[1]['participations'][0]['status'], 'REMOVED')
        self.assertEqual(self.host.call(f'/activities/{self.id}', 'PATCH', {'status': 'CLOSED'})[0], 200)
        self.assertEqual(self.other.call(f'/activities/{self.id}/apply', 'POST', {})[0], 409)
        self.assertEqual(self.host.call(f'/activities/{self.id}', 'PATCH', {'status': 'OPEN'})[0], 200)
        self.assertEqual(self.host.call(f'/activities/{self.id}', 'PATCH', {'status': 'COMPLETED'})[0], 200)
        self.assertEqual(self.host.call(f'/activities/{self.id}', 'PATCH', {'status': 'OPEN'})[0], 409)

    def test_notifications_reminders_and_csrf(self):
        self.review(self.apply(self.member))
        self.assertTrue(self.member.call('/notifications')[1]['notifications'])
        self.member.call('/notifications/read', 'POST', {})
        self.assertTrue(all(n['read'] for n in self.member.call('/notifications')[1]['notifications']))
        with server.connect() as db:
            db.execute('UPDATE activities SET start=? WHERE id=?', ((server.now()+timedelta(hours=1)).isoformat(), self.id))
        server.reminder_tick()
        before = len(self.member.call('/notifications')[1]['notifications'])
        server.reminder_tick()
        self.assertEqual(len(self.member.call('/notifications')[1]['notifications']), before)
        self.assertTrue(any('兩小時' in n['text'] for n in self.member.call('/notifications')[1]['notifications']))
        self.assertEqual(self.host.call('/logout', 'POST', {}, headers={'Content-Type':'application/json'})[0], 403)
        self.assertEqual(self.host.call('/logout', 'POST', {}, headers={'X-JoinNow':'1','Origin':'https://example.com'})[0], 403)

    def test_distance_filter_sort_and_unknown_locations(self):
        for title, lat, online in [('near',24.18,False),('far',25.04,False),('online',None,True)]:
            code, result = self.host.call('/activities','POST',self.payload | {'title':title,'latitude':lat,'longitude':120.65 if lat else None,'is_online':online})
            self.assertEqual(code,200,result)
        q='/activities?latitude=24.1795&longitude=120.6497&radius_km=5&sort=distance'
        code, result=self.member.call(q)
        self.assertEqual(code,200,result)
        self.assertEqual([a['title'] for a in result['activities']],['near','online'])
        self.assertEqual(result['meta']['unknown_coordinates_excluded'],1)
        self.assertLess(result['activities'][0]['distance_km'],.1)
        self.assertIsNone(result['activities'][1]['distance_km'])
        self.assertEqual(len(self.member.call(q+'&include_online=0')[1]['activities']),1)
        self.assertEqual(self.member.call('/activities?radius_km=5')[0],400)
        self.assertEqual(self.member.call('/activities?sort=distance')[0],400)

    def test_distance_math_and_unrounded_boundary(self):
        self.assertEqual(haversine((0,0),(0,0)),0)
        self.assertAlmostEqual(haversine((0,0),(0,1)),111.195,places=2)
        a={'latitude':0,'longitude':.0009,'is_online':False}
        # About .100075 km rounds to .10, but must remain outside .10 km.
        self.assertEqual(locate([a],(0,0),.1)[0],[])
        self.assertEqual(len(locate([a],(0,0),.101)[0]),1)

    def test_coordinate_validation_and_online_roundtrip(self):
        for values in [{'latitude':91,'longitude':120},{'latitude':24},{'latitude':True,'longitude':120},{'latitude':float('nan'),'longitude':120},{'latitude':24,'longitude':float('inf')},{'is_online':'false'}]:
            self.assertEqual(self.host.call('/activities','POST',self.payload|values)[0],400)
        for query in ['latitude=NaN&longitude=120','latitude=24','latitude=24&longitude=120&radius_km=-1']:
            self.assertEqual(self.member.call('/activities?'+query)[0],400)
        code,a=self.host.call('/activities','POST',self.payload|{'is_online':True,'latitude':24,'longitude':120})
        self.assertEqual(code,200)
        self.assertIsNone(a['latitude'])
        self.assertEqual(self.member.call(f'/activities/{a["id"]}')[1]['distance_status'],'online')

    def test_recommendation_interest_availability_and_conflict(self):
        start=server.date_value(self.payload['start']).replace(microsecond=0)
        later=self.payload|{'title':'later','category':'學習共創','start':(start+timedelta(hours=4)).isoformat(),'end':(start+timedelta(hours=6)).isoformat()}
        later_id=self.host.call('/activities','POST',later)[1]['id']
        self.member.call('/profile','PATCH',{'name':'member','preferences':{'categories':['運動健身'],'max_distance':10}})
        code,r=self.member.call('/recommendations')
        self.assertEqual(code,200,r)
        self.assertEqual(r['recommendations'][0]['id'],self.id)
        self.assertEqual(r['recommendations'][0]['score_breakdown']['interest'],40)
        self.assertTrue(r['meta']['personalized'])
        self.assertEqual(self.host.call('/recommendations')[1]['total'],0)
        pending=self.apply(self.member)
        self.assertNotIn(self.id,[a['id'] for a in self.member.call('/recommendations')[1]['recommendations']])
        self.review(pending)
        collision=self.host.call('/activities','POST',self.payload|{'title':'collision'})[1]['id']
        r=self.member.call('/recommendations')[1]
        self.assertNotIn(collision,[a['id'] for a in r['recommendations']])
        self.assertEqual(r['meta']['conflicts_excluded'],1)
        self.assertIn(later_id,[a['id'] for a in r['recommendations']])
        prefs={'from':(start+timedelta(hours=4)).isoformat(),'to':(start+timedelta(hours=7)).isoformat()}
        self.member.call('/profile','PATCH',{'name':'member','preferences':prefs})
        r=self.member.call('/recommendations')[1]['recommendations']
        self.assertEqual([a['id'] for a in r],[later_id])
        self.assertNotIn('availability',r[0]['score_breakdown'])
        query=urlencode(prefs)
        r=self.member.call('/recommendations?'+query)[1]['recommendations']
        self.assertEqual([a['id'] for a in r],[later_id])
        self.assertEqual(r[0]['score_breakdown']['availability'],25)
        search=self.member.call('/activities?sort=recommended')[1]['activities']
        self.assertIn(self.id,[a['id'] for a in search])
        self.assertIn(collision,[a['id'] for a in search])

    def test_recommendation_cold_start_and_history(self):
        anonymous=Client(self.base)
        self.assertEqual(anonymous.call('/recommendations')[0],200)
        self.assertFalse(anonymous.call('/recommendations')[1]['meta']['personalized'])
        self.review(self.apply(self.member))
        self.host.call(f'/activities/{self.id}','PATCH',{'status':'COMPLETED'})
        new_id=self.host.call('/activities','POST',self.payload|{'latitude':24.1795,'longitude':120.6497})[1]['id']
        r=self.member.call('/recommendations?latitude=24.1795&longitude=120.6497')[1]['recommendations']
        self.assertEqual(r[0]['id'],new_id)
        self.assertEqual(r[0]['score_breakdown']['history'],10)
        self.assertEqual(r[0]['score_breakdown']['distance'],20)
        self.assertEqual(r[0]['recommendation_score'],sum(r[0]['score_breakdown'].values()))
        self.assertLessEqual(r[0]['recommendation_score'],100)

    def test_password_change_rotates_sessions_and_preserves_account(self):
        stale=Client(self.base)
        stale.call('/login','POST',{'email':'user1@example.com','password':'TestPassword123!'})
        before=self.member.call('/me')[1]['user']
        other=self.other.call('/me')[1]['user']
        self.assertEqual(self.member.call('/security')[1]['active_sessions'],2)
        with server.connect() as db:
            old_hashes={r[0] for r in db.execute('SELECT token FROM sessions WHERE member_id=?',(before['id'],))}
            old_password=db.execute('SELECT password FROM members WHERE id=?',(before['id'],)).fetchone()[0]
        body={'current_password':'TestPassword123!','new_password':'  NewPass123!  ','confirm_password':'  NewPass123!  '}
        code,result=self.member.call('/security/password','POST',body)
        self.assertEqual(code,200,result)
        self.assertEqual(result['security']['active_sessions'],1)
        self.assertTrue(result['security']['password_changed_at'])
        self.assertEqual(self.member.call('/me')[1]['user'],before)
        self.assertIsNone(stale.call('/me')[1]['user'])
        self.assertEqual(stale.call('/security')[0],401)
        self.assertEqual(self.other.call('/me')[1]['user'],other)
        with server.connect() as db:
            hashes={r[0] for r in db.execute('SELECT token FROM sessions WHERE member_id=?',(before['id'],))}
            saved=db.execute('SELECT password FROM members WHERE id=?',(before['id'],)).fetchone()[0]
        self.assertFalse(old_hashes & hashes)
        self.assertNotEqual(saved,old_password)
        self.assertNotIn(body['new_password'],saved)
        login=Client(self.base)
        for wrong in ('TestPassword123!','NewPass123!'):
            self.assertEqual(login.call('/login','POST',{'email':'user1@example.com','password':wrong})[0],401)
        self.assertEqual(login.call('/login','POST',{'email':'user1@example.com','password':body['new_password']})[0],200)

    def test_password_validation_and_authentication(self):
        valid={'current_password':'TestPassword123!','new_password':'NewPass123!','confirm_password':'NewPass123!'}
        self.assertEqual(Client(self.base).call('/security')[0],401)
        self.assertEqual(Client(self.base).call('/security/password','POST',valid)[0],401)
        for change in [{'new_password':'short','confirm_password':'short'},
                       {'confirm_password':'different'},{'current_password':None},
                       {'new_password':'x'*129,'confirm_password':'x'*129},
                       {'new_password':'TestPassword123!','confirm_password':'TestPassword123!'},
                       {'current_password':'wrong'},{'member_id':1}]:
            code,result=self.member.call('/security/password','POST',valid|change)
            self.assertEqual(code,400,result)
            self.assertIsNotNone(self.member.call('/me')[1]['user'])
        self.assertIsNone(self.member.call('/security')[1]['password_changed_at'])
        self.assertEqual(self.member.call('/security')[1]['active_sessions'],1)

    def test_password_attempt_throttle_persists_across_sessions(self):
        from unittest.mock import patch
        valid={'current_password':'TestPassword123!','new_password':'NewPass123!','confirm_password':'NewPass123!'}
        for attempt in range(5):
            self.assertEqual(self.member.call('/security/password','POST',valid|{'current_password':'wrong'})[0],400 if attempt<4 else 429)
        retry=Client(self.base)
        retry.call('/login','POST',{'email':'user1@example.com','password':'TestPassword123!'})
        self.assertEqual(retry.call('/security/password','POST',valid)[0],429)
        self.assertEqual(self.other.call('/security/password','POST',valid)[0],200)
        with patch('server.time.time',return_value=__import__('time').time()+901):
            self.assertEqual(retry.call('/security/password','POST',valid)[0],200)
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM password_attempts').fetchone()[0],0)

    def test_password_change_failure_rolls_back_sessions_and_password(self):
        from unittest.mock import patch
        before=self.member.call('/security')[1]
        with server.connect() as db:
            original=[tuple(r) for r in db.execute('SELECT * FROM members')]
            sessions=[tuple(r) for r in db.execute('SELECT * FROM sessions')]
        with patch('server.security_details',side_effect=RuntimeError('simulated failure')):
            self.assertEqual(self.member.call('/security/password','POST',{'current_password':'TestPassword123!','new_password':'NewPass123!','confirm_password':'NewPass123!'})[0],500)
        with server.connect() as db:
            self.assertEqual([tuple(r) for r in db.execute('SELECT * FROM members')],original)
            self.assertEqual([tuple(r) for r in db.execute('SELECT * FROM sessions')],sessions)
        self.assertEqual(self.member.call('/security')[1],before)

    def test_concurrent_password_change_has_only_one_winner(self):
        second=Client(self.base)
        second.call('/login','POST',{'email':'user1@example.com','password':'TestPassword123!'})
        body={'current_password':'TestPassword123!','new_password':'NewPass123!','confirm_password':'NewPass123!'}
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(lambda c:c.call('/security/password','POST',body)[0],(self.member,second)))
        self.assertEqual(sorted(results),[200,401])

    def test_profile_roundtrip_private_and_clearable(self):
        other=self.other.call('/me')[1]['user']
        body={'name':'New Name','bio':'  Likes outdoor activities  ','preferences':{
            'categories':['運動健身','運動健身'],'max_distance':25,
            'from':'2026-12-01T10:00:00Z','to':'2026-12-01T12:00:00Z'}}
        code,result=self.member.call('/profile','PATCH',body)
        self.assertEqual(code,200,result)
        user=result['user']
        self.assertEqual(user,self.member.call('/me')[1]['user'])
        self.assertEqual(user['bio'],'Likes outdoor activities')
        self.assertEqual(user['preferences']['categories'],['運動健身'])
        self.assertEqual(user['preferences']['from'],'2026-12-01T18:00:00+08:00')
        self.assertEqual(self.other.call('/me')[1]['user'],other)
        self.member.call('/profile','PATCH',{'name':'New Name','bio':'','preferences':{}})
        cleared=self.member.call('/me')[1]['user']
        self.assertEqual(cleared['bio'],'')
        self.assertEqual(cleared['preferences'],{'categories':[],'max_distance':10,'from':'','to':''})

    def test_profile_invalid_changes_are_atomic(self):
        before=self.member.call('/me')[1]['user']
        invalid=[{'bio':None},{'bio':'x'*301},{'email':'other@example.com'},
                 {'id':1},{'member_id':1},{'preferences':{'max_distance':True}},
                 {'preferences':{'max_distance':501}},
                 {'preferences':{'from':'2026-12-01T18:00:00+08:00'}},
                 {'preferences':{'from':'invalid','to':'invalid'}},
                 {'preferences':{'categories':['unknown']}}]
        for change in invalid:
            code,result=self.member.call('/profile','PATCH',{'name':'Changed'}|change)
            self.assertEqual(code,400,result)
            self.assertEqual(self.member.call('/me')[1]['user'],before)
        self.assertEqual(Client(self.base).call('/profile','PATCH',{'name':'Changed'})[0],401)

    def test_schema_upgrade_is_idempotent(self):
        # Simulate the previous schema on another isolated database.
        original=server.DB_PATH
        try:
            server.DB_PATH=Path(self.temp.name)/'legacy.sqlite3'
            with server.connect() as db:
                schema=(server.ROOT/'schema.sql').read_text(encoding='utf-8')
                schema=schema.replace('latitude REAL, longitude REAL,','').replace('is_online INTEGER NOT NULL DEFAULT 0 CHECK(is_online IN (0,1)),','')
                schema=schema.replace(", bio TEXT NOT NULL DEFAULT ''",'')
                schema=schema.replace(', password_changed_at TEXT','').replace(', email_verified_at TEXT','')
                schema=schema.replace(",\n kind TEXT NOT NULL DEFAULT 'general', scheduled_for TEXT",'')
                db.executescript(schema)
                db.execute('DROP TABLE password_attempts')
                db.execute('DROP TABLE email_tokens')
                db.execute("INSERT INTO members(email,name,password) VALUES('legacy@example.com','legacy','preserved')")
            server.initialize()
            server.initialize()
            with server.connect() as db:
                self.assertEqual(db.execute('SELECT name FROM members').fetchone()[0],'legacy')
                self.assertEqual(db.execute('SELECT bio,password FROM members').fetchone()[:],('','preserved'))
                self.assertIsNone(db.execute('SELECT password_changed_at FROM members').fetchone()[0])
                self.assertEqual(db.execute('PRAGMA user_version').fetchone()[0],21)
                self.assertIsNone(db.execute('SELECT email_verified_at FROM members').fetchone()[0])
                self.assertEqual(db.execute('SELECT COUNT(*) FROM password_attempts').fetchone()[0],0)
                self.assertTrue({'latitude','longitude','is_online'} <= {r['name'] for r in db.execute('PRAGMA table_info(activities)')})
                self.assertTrue({'kind','scheduled_for'} <= {r['name'] for r in db.execute('PRAGMA table_info(notifications)')})
        finally:
            server.DB_PATH=original

    def test_drafting_is_authenticated_and_does_not_publish(self):
        from unittest.mock import patch
        self.assertEqual(Client(self.base).call('/draft','POST',{'text':'明天打羽球'})[0],401)
        before=self.host.call('/dashboard')[1]['hosted']
        with patch.dict(__import__('os').environ,{'OPENAI_API_KEY':'','JOINNOW_AI_MODEL':''}):
            self.assertEqual(self.member.call('/draft/config')[1]['mode'],'local')
            code,r=self.host.call('/draft','POST',{'text':'明天晚上八點在逢甲附近打羽球，缺兩個人。'})
            self.assertEqual(code,200,r)
            self.assertEqual(r['draft']['capacity'],3)
            self.assertEqual(self.host.call('/draft','POST',{'text':''})[0],400)
            code,r=self.host.call('/draft','POST',{'answers':{'title':'桌遊交流','place_mode':'online','capacity':'5'}})
            self.assertEqual(code,200,r)
            self.assertEqual((r['draft']['title'],r['draft']['category'],r['draft']['capacity']),('桌遊交流','遊戲娛樂',5))
            self.assertTrue(r['draft']['is_online'])
            self.assertIsNone(r['draft']['start'])
            self.assertIsNone(r['draft']['location'])
            for invalid in ({'title':'桌遊','capacity':'五'}, {'title':'桌遊','start':'2026-02-30T10:00'}, {'capacity':'4'}):
                self.assertEqual(self.host.call('/draft','POST',{'answers':invalid})[0],400)
        self.assertEqual(self.host.call('/dashboard')[1]['hosted'],before)

    def test_inbox_single_read_permissions_and_snapshot_bulk_read(self):
        self.review(self.apply(self.member))
        feed=self.member.call('/notifications')[1]
        first=feed['notifications'][0]['id']; boundary=feed['summary']['latest_id']
        self.assertEqual(self.other.call(f'/notifications/{first}/read','POST',{'read':True})[0],404)
        self.assertEqual(self.member.call(f'/notifications/{first}/read','POST',{'read':'true'})[0],400)
        self.assertEqual(self.member.call(f'/notifications/{first}/read','POST',{'read':True})[1]['unread'],0)
        self.assertEqual(self.member.call(f'/notifications/{first}/read','POST',{'read':False})[1]['unread'],1)
        uid=self.member.call('/me')[1]['user']['id']
        with server.connect() as db: server.notify(db,uid,self.id,'new after snapshot',kind='activity')
        self.member.call('/notifications/read','POST',{'through_id':boundary})
        self.assertEqual(self.member.call('/notifications/summary')[1]['unread'],1)
        self.assertEqual(self.other.call('/notifications/summary')[1]['total'],0)

    def test_inbox_pagination_filter_and_validation(self):
        uid=self.member.call('/me')[1]['user']['id']
        with server.connect() as db:
            for i in range(5): server.notify(db,uid,self.id,f'notice {i}',kind='activity' if i%2 else 'application')
        first=self.member.call('/notifications?limit=2')[1]
        second=self.member.call('/notifications?limit=2&before='+str(first['next_cursor']))[1]
        self.assertFalse({n['id'] for n in first['notifications']} & {n['id'] for n in second['notifications']})
        self.assertTrue(all(n['kind']=='activity' for n in self.member.call('/notifications?kind=activity')[1]['notifications']))
        for q in ['limit=0','limit=51','read=invalid','kind=invalid','before=-1']:
            self.assertEqual(self.member.call('/notifications?'+q)[0],400)

    def test_reminder_settings_are_private_validated_and_separate(self):
        settings={'start_reminders':False,'lead_minutes':30,'recruitment_reminders':False}
        self.assertEqual(self.member.call('/notifications/settings','PATCH',settings)[0],200)
        self.assertTrue(self.other.call('/notifications/settings')[1]['start_reminders'])
        self.member.call('/profile','PATCH',{'name':'member','preferences':{}})
        self.assertEqual(self.member.call('/notifications/settings')[1],settings)
        for bad in [settings|{'lead_minutes':15},settings|{'start_reminders':'false'},settings|{'lead_minutes':True}]:
            self.assertEqual(self.member.call('/notifications/settings','PATCH',bad)[0],400)

    def test_reminder_reschedule_leave_and_concurrent_deduplication(self):
        from unittest.mock import patch
        self.review(self.apply(self.member))
        current=server.now().replace(microsecond=0)
        def reschedule(hours):
            with server.connect() as db: db.execute('UPDATE activities SET start=? WHERE id=?',((current+timedelta(hours=hours)).isoformat(),self.id))
        reschedule(1)
        with patch('server.now',return_value=current):
            with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool: list(pool.map(lambda _:server.reminder_tick(),range(2)))
        reminders=lambda:[n for n in self.member.call('/notifications')[1]['notifications'] if n['kind']=='reminder']
        self.assertEqual(len(reminders()),1)
        reschedule(1.5)
        server.reminder_tick()
        self.assertEqual(len(reminders()),2)
        self.assertTrue(any(n['outdated'] for n in reminders()))
        p=self.member.call(f'/activities/{self.id}')[1]['my_participation']['id']
        self.member.call(f'/participations/{p}/leave','POST',{})
        reschedule(.5); server.reminder_tick()
        self.assertEqual(len(reminders()),2)
        self.assertTrue(all(n['outdated'] for n in reminders()))

    def test_recruitment_reminder_gates_and_pending_count(self):
        self.apply(self.member)
        current=server.now()
        with server.connect() as db:
            db.execute('UPDATE activities SET start=?,deadline=? WHERE id=?',((current+timedelta(hours=3)).isoformat(),(current+timedelta(hours=1)).isoformat(),self.id))
        server.reminder_tick(); server.reminder_tick()
        notices=[n for n in self.host.call('/notifications')[1]['notifications'] if n['kind']=='reminder']
        self.assertEqual(len(notices),1)
        self.assertIn('1 筆申請',notices[0]['text'])
        self.host.call(f'/activities/{self.id}','PATCH',{'status':'CLOSED'})
        self.assertTrue(next(n for n in self.host.call('/notifications')[1]['notifications'] if n['id']==notices[0]['id'])['outdated'])
        with server.connect() as db: db.execute('DELETE FROM notifications WHERE kind=?',('reminder',))
        server.reminder_tick()
        self.assertFalse(any(n['kind']=='reminder' for n in self.host.call('/notifications')[1]['notifications']))

    def test_start_reminder_opt_out_and_lead_time(self):
        self.review(self.apply(self.member))
        self.member.call('/notifications/settings','PATCH',{'start_reminders':True,'lead_minutes':30,'recruitment_reminders':True})
        current=server.now()
        with server.connect() as db: db.execute('UPDATE activities SET start=? WHERE id=?',((current+timedelta(minutes=40)).isoformat(),self.id))
        server.reminder_tick()
        self.assertFalse(any(n['kind']=='reminder' for n in self.member.call('/notifications')[1]['notifications']))
        self.member.call('/notifications/settings','PATCH',{'start_reminders':False,'lead_minutes':30,'recruitment_reminders':True})
        with server.connect() as db: db.execute('UPDATE activities SET start=? WHERE id=?',((current+timedelta(minutes=20)).isoformat(),self.id))
        server.reminder_tick()
        self.assertFalse(any(n['kind']=='reminder' for n in self.member.call('/notifications')[1]['notifications']))

    def test_pending_applicants_receive_changes_without_noop_spam(self):
        self.apply(self.member)
        self.host.call(f'/activities/{self.id}','PATCH',self.payload)
        self.assertEqual(self.member.call('/notifications/summary')[1]['total'],0)
        self.host.call(f'/activities/{self.id}','PATCH',self.payload|{'location':'new venue'})
        notices=self.member.call('/notifications')[1]['notifications']
        self.assertEqual(notices[0]['kind'],'activity')
        self.assertIn('集合方式',notices[0]['text'])
        self.assertEqual(self.member.call('/notifications')[1]['upcoming'],[])
        self.host.call(f'/activities/{self.id}','PATCH',{'status':'CLOSED'})
        self.assertIn('關閉招募',self.member.call('/notifications')[1]['notifications'][0]['text'])

    def test_workspace_is_private_and_counts_host_reviews(self):
        self.apply(self.member);self.apply(self.other)
        host=self.host.call('/dashboard')[1]
        self.assertEqual(host['summary']['to_review'],2)
        self.assertEqual(host['hosted'][0]['pending_count'],2)
        member=self.member.call('/dashboard')[1]
        self.assertEqual(member['hosted'],[])
        self.assertEqual(len(member['applications']),1)
        self.assertEqual(member['summary']['waiting'],1)
        self.assertNotIn('pending_count',member['applications'][0])
        self.assertEqual(Client(self.base).call('/dashboard')[0],401)

    def test_departure_shows_latest_visible_announcement_for_confirmed_attendees(self):
        application_id=self.apply(self.member)
        self.apply(self.other)
        self.review(application_id)
        host_id=self.host.call('/me')[1]['user']['id']
        chat=f'/activities/{self.id}/chat'
        for key,body in [('09982cda-10ab-46e8-92b5-6722b176175c','舊集合點'),
                         ('e0deafa6-9e56-4458-a06a-941489a8b863','最新集合點')]:
            self.assertEqual(self.host.call(chat,'POST',{'kind':'announcement','message':body,'request_id':key})[0],200)
        # A busy regular chat must not hide the last announcement from the departure card.
        with server.connect() as db:
            for index in range(41):
                db.execute("""INSERT INTO activity_messages(activity_id,member_id,kind,body,created,request_id)
                    VALUES (?,?,'chat',?,?,?)""",(self.id,host_id,'一般訊息',server.stamp(),f'departure-fixture-{index}'))
        for client,tab in [(self.host,'hosted'),(self.member,'joined'),(self.member,'participations')]:
            item=client.call('/dashboard?tab='+tab)[1]['items'][0]
            self.assertEqual(item['latest_announcement']['body'],'最新集合點')
        pending=self.other.call('/dashboard?tab=applications')[1]['items'][0]
        self.assertNotIn('latest_announcement',pending)
        self.assertEqual(self.member.call(f'/blocks/{host_id}','POST',{})[0],200)
        self.assertIsNone(self.member.call('/dashboard?tab=joined')[1]['items'][0]['latest_announcement'])

    def test_workspace_end_time_does_not_complete_activity(self):
        from unittest.mock import patch
        end=server.date_value(self.payload['end'])
        with patch('server.now',return_value=end+timedelta(seconds=1)):
            d=self.host.call('/dashboard')[1]
        self.assertEqual(d['hosted'][0]['phase'],'ended')
        self.assertEqual(d['hosted'][0]['status'],'OPEN')
        self.assertEqual(d['summary']['completed'],0)
        self.host.call(f'/activities/{self.id}','PATCH',{'status':'COMPLETED'})
        self.assertEqual(self.host.call('/dashboard')[1]['summary']['completed'],1)

    def test_workspace_keeps_accepted_then_left_history(self):
        self.review(self.apply(self.member))
        d=self.member.call('/dashboard')[1]
        self.assertEqual(len(d['joined']),1)
        self.assertEqual(d['summary']['upcoming'],1)
        pid=d['joined'][0]['id']
        self.member.call(f'/participations/{pid}/leave','POST',{})
        d=self.member.call('/dashboard')[1]
        self.assertEqual(d['joined'],[])
        self.assertEqual(d['applications'][0]['status'],'ACCEPTED')
        self.assertEqual(d['applications'][0]['participation_status'],'LEFT')
        self.assertEqual(d['participations'][0]['status'],'LEFT')

    def test_private_draft_revision_and_atomic_publish_replay(self):
        key = '8772d30b-522f-4cb3-af5e-e782e35c94ac'
        self.assertEqual(Client(self.base).call('/composition')[0], 401)
        fields = {'title': '私人的活動草稿', 'capacity': '3'}
        code, saved = self.host.call('/composition/draft', 'PATCH', {'revision': None, 'fields': fields})
        self.assertEqual(code, 200, saved)
        revision = saved['draft']['revision']
        self.assertIsNone(self.member.call('/composition')[1]['draft'])
        self.assertEqual(self.host.call('/composition/draft', 'PATCH', {'revision': None, 'fields': fields})[0], 409)
        payload = self.payload | {'title': fields['title'], 'capacity': 3, 'request_id': key, 'draft_revision': revision}
        self.assertEqual(self.host.call('/activities', 'POST', payload | {'capacity': 1})[0], 400)
        self.assertEqual(self.host.call('/composition')[1]['draft']['revision'], revision)
        code, published = self.host.call('/activities', 'POST', payload)
        self.assertEqual(code, 200, published)
        self.assertIsNone(self.host.call('/composition')[1]['draft'])
        self.assertEqual(self.host.call('/activities', 'POST', payload)[1]['id'], published['id'])
        self.assertEqual(self.host.call('/activities', 'POST', payload | {'capacity': 4})[0], 409)
        self.assertEqual(len(self.member.call('/activities?q='+fields['title'])[1]['activities']), 1)

    def test_private_templates_remove_dates_links_and_account_access(self):
        template = {'name': '每週共讀', 'fields': {'title': '共讀', 'capacity': 4,
                    'place_mode': 'online', 'location': 'HTTPS://meet.example/session',
                    'description': '一起共讀 HTTPS://meet.example/session'}}
        code, stored = self.host.call('/composition/templates', 'POST', template)
        self.assertEqual(code, 200, stored)
        self.assertEqual(stored['fields']['description'], '一起共讀')
        self.assertEqual(stored['fields']['location'], '')
        self.assertEqual(self.member.call('/composition')[1]['templates'], [])
        endpoint = '/composition/templates/'+stored['id']
        self.assertEqual(self.member.call(endpoint, 'PATCH', template)[0], 404)
        self.assertEqual(self.member.call(endpoint+'/remove', 'POST', {})[0], 404)
        self.assertEqual(self.host.call(endpoint, 'PATCH', template | {'fields': {'start': self.payload['start']}})[0], 400)
        self.assertEqual(self.host.call('/composition/defaults', 'PATCH', {'capacity': True})[0], 400)
        self.assertEqual(self.host.call('/composition/defaults', 'PATCH', {'locations': [' 園區 ', '園區']})[1]['locations'], ['園區'])
        self.assertEqual(self.host.call(endpoint+'/remove', 'POST', {})[0], 200)

    def test_time_pending_invitation_excluded_from_timed_features(self):
        payload = self.payload | {'title': '時間待協調驗收', 'start': '', 'end': '',
                                  'deadline': (server.now()+timedelta(days=7)).isoformat(), 'time_pending': True}
        self.assertEqual(self.host.call('/activities', 'POST', payload | {'start': self.payload['start']})[0], 400)
        status, item = self.host.call('/activities', 'POST', payload)
        self.assertEqual(status, 200, item)
        endpoint = '/activities/'+str(item['id'])
        status, detail = self.host.call(endpoint)
        self.assertEqual(status, 200, detail)
        self.assertFalse(detail['can_download_calendar'])
        self.assertFalse(detail['checkin']['available'])
        self.assertEqual(self.host.call(endpoint+'/calendar.ics')[0], 409)
        self.assertEqual(self.host.call(endpoint+'/ticket', 'POST', {})[0], 409)
        self.assertEqual(self.host.call(endpoint,'PATCH',{'status':'COMPLETED'})[0],409)
        self.assertEqual(self.host.call('/activity-series','POST',payload|{'request_id':'a'*32,'series':{'count':2,'interval_weeks':1}})[0],400)
        self.assertEqual(self.host.call('/dashboard?tab=hosted&status=time_pending')[1]['items'][0]['phase'], 'time_pending')
        self.assertEqual(self.member.call('/activities?q='+payload['title'])[1]['pagination']['total'], 1)
        self.assertEqual(self.member.call('/activities?q='+payload['title']+'&from='+self.payload['deadline'].replace('+','%2B'))[1]['pagination']['total'], 0)
        self.assertEqual(self.member.call(endpoint+'/apply','POST',{})[0],200)
        application = self.member.call('/dashboard?tab=applications')[1]['items'][0]['id']
        self.assertEqual(self.host.call('/applications/'+str(application)+'/review','POST',{'decision':'ACCEPTED'})[0],200)
        self.assertEqual(self.member.call('/dashboard?tab=joined')[1]['items'][0]['phase'],'time_pending')
        self.assertEqual(self.member.call('/notifications')[1]['upcoming'],[])
        self.assertEqual(self.host.call(endpoint,'PATCH',self.payload)[0],200)
        self.assertTrue(self.member.call(endpoint)[1]['can_download_calendar'])
        self.assertEqual(self.host.call(endpoint,'PATCH',payload)[0],409)


    def test_legacy_activity_requires_approval_for_registration_and_waitlist(self):
        endpoint=f'/activities/{self.id}'
        status, updated = self.host.call(endpoint,'PATCH',self.payload|{'approval_required':False,'offer_minutes':25})
        self.assertEqual(status,200)
        self.assertTrue(updated['approval_required'])
        with server.connect() as db:
            db.execute('UPDATE activities SET approval_required=0 WHERE id=?',(self.id,))
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            results=list(pool.map(lambda client:client.call(endpoint+'/apply','POST',{}),(self.member,self.other)))
        self.assertEqual(results,[(200,{'ok':True,'joined':False})]*2)
        winner,waiting=self.member,self.other
        unreviewed=winner.call(endpoint)[1]
        self.assertTrue(unreviewed['approval_required'])
        self.assertEqual(unreviewed['confirmed'],1)
        self.assertEqual(unreviewed['remaining'],1)
        self.assertIsNone(unreviewed['my_participation'])
        self.assertFalse(unreviewed['can_download_calendar'])
        self.assertEqual(winner.call(endpoint+'/apply','POST',{})[0],409)
        application=unreviewed['my_applications'][0]['id']
        other_application=waiting.call(endpoint)[1]['my_applications'][0]['id']
        self.assertEqual(self.review(application)[0],200)
        self.assertEqual(self.review(other_application)[0],409)
        self.assertEqual(self.review(other_application,'REJECTED')[0],200)
        detail=winner.call(endpoint)[1]
        self.assertEqual(detail['confirmed'],2)
        self.assertTrue(detail['can_download_calendar'])
        code, candidate=waiting.call(endpoint+'/waitlist','POST',{})
        self.assertEqual(code,200)
        self.assertEqual(waiting.call(endpoint)[1]['my_waitlist']['status'],'WAITING')
        self.assertEqual(winner.call(f'/participations/{detail["my_participation"]["id"]}/leave','POST',{})[0],200)
        self.assertEqual(waiting.call(endpoint)[1]['my_waitlist']['status'],'WAITING')
        self.assertEqual(self.host.call(f'/waitlist/{candidate["id"]}/review','POST',{'decision':'APPROVED'})[0],200)
        current=waiting.call(endpoint)[1]
        self.assertEqual(current['my_waitlist']['status'],'OFFERED')
        self.assertEqual(current['reserved'],1)
        duration=server.date_value(current['my_waitlist']['offer_expires'])-server.now()
        self.assertGreater(duration,timedelta(minutes=24))
        self.assertLessEqual(duration,timedelta(minutes=25))
        self.assertEqual(waiting.call(endpoint,'PATCH',{'status':'CANCELLED'})[0],403)
        for _ in range(2):
            code,item=self.host.call(endpoint,'PATCH',{'status':'CANCELLED','reason':'場地臨時關閉'})
            self.assertEqual(code,200,item)
            self.assertEqual(item['status'],'CANCELLED')
            self.assertEqual(item['reserved'],0)
        updated=waiting.call(endpoint)[1]
        self.assertFalse(updated['checkin']['available'])
        self.assertEqual(updated['my_waitlist']['status'],'EXPIRED')
        self.assertEqual(len([item for item in waiting.call('/notifications')[1]['notifications'] if '已取消' in item['text']]),1)
        self.assertEqual(self.host.call(endpoint,'PATCH',{'status':'OPEN'})[0],409)
        self.assertEqual(self.host.call(endpoint+'/calendar.ics')[0],409)
        self.assertEqual(self.host.call('/dashboard?tab=hosted&status=cancelled')[1]['pagination']['total'],1)

    def test_search_location_format_and_deduplicated_page_counts(self):
        code,item=self.host.call('/activities','POST',self.payload|{'is_online':True,'location':'讀書伺服器'})
        self.assertEqual(code,200,item)
        self.assertEqual(self.member.call('/activities?format=online&location=伺服器')[1]['pagination']['total'],1)
        self.assertEqual(self.member.call('/activities?format=venue&location=伺服器')[1]['pagination']['total'],0)
        filtered=self.member.call(f'/activities?exclude_ids={item["id"]}&page_size=1')[1]
        self.assertEqual(filtered['pagination']['total'],1)
        self.assertFalse(filtered['pagination']['has_more'])


    def test_report_review_restriction_appeal_and_audit(self):
        host_id=self.host.call('/me')[1]['user']['id']
        admin_id=self.other.call('/me')[1]['user']['id']
        with server.connect() as db:
            db.execute("UPDATE members SET role='ADMIN' WHERE id=?",(admin_id,))
        route=f'/activities/{self.id}/report'
        body={'subject_id':host_id,'kind':'spam','description':'重複刊登，需要審查','evidence':'私人檢舉證據'}
        self.assertEqual(Client(self.base).call(route,'POST',body)[0],401)
        code,result=self.member.call(route,'POST',body)
        self.assertEqual(code,200,result)
        case=result['id']
        self.assertEqual(self.member.call(route,'POST',body)[0],409)
        self.assertEqual(self.host.call('/activities','POST',self.payload)[0],200)
        self.assertEqual(self.host.call('/moderation/mine')[1]['decisions'],[])
        self.assertEqual(self.host.call('/moderation/staff')[0],403)
        self.assertEqual(self.member.call('/moderation/staff')[0],403)
        self.assertNotIn('私人檢舉證據',json.dumps(self.member.call('/moderation/mine')[1],ensure_ascii=False))
        self.assertIn('私人檢舉證據',json.dumps(self.other.call('/moderation/staff')[1],ensure_ascii=False))
        review=f'/moderation/cases/{case}/review'
        action={'decision':'ACTIONED','level':5,'reason':'審查說明','verified_evidence':'另行核實的紀錄'}
        self.assertEqual(self.member.call(review,'POST',action)[0],403)
        self.assertEqual(self.other.call(review,'POST',action)[0],409)
        self.assertEqual(self.other.call(review,'POST',action|{'level':2,'verified_evidence':''})[0],400)
        with server.connect() as db:
            db.execute("UPDATE members SET role='ADMIN' WHERE id=?",(host_id,))
        self.assertEqual(self.host.call(review,'POST',action|{'level':2})[0],403)
        self.assertFalse(any(row['id']==case for row in self.host.call('/moderation/staff')[1]['cases']))
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            statuses = list(pool.map(lambda _:self.other.call(review,'POST',action|{'level':2})[0],range(2)))
        self.assertEqual(sorted(statuses),[200,409])
        self.assertEqual(self.host.call('/activities','POST',self.payload)[0],403)
        self.assertEqual(self.host.call('/activity-series','POST',{})[0],403)
        self.assertEqual(self.host.call(f'/activities/{self.id}/copy','POST',{})[0],403)
        case_base=f'/moderation/cases/{case}'
        self.assertEqual(self.member.call(case_base+'/appeal','POST',{'note':'冒用申訴'})[0],404)
        self.assertEqual(self.host.call(case_base+'/appeal','POST',{'note':'提出核對資料'})[0],200)
        self.assertEqual(self.host.call('/activities','POST',self.payload)[0],403)
        self.assertEqual(self.other.call(case_base+'/appeal-review','POST',{'decision':'REVOKED','reason':'目前證據不足'})[0],200)
        self.assertEqual(self.host.call('/activities','POST',self.payload)[0],200)
        my=self.host.call('/moderation/mine')[1]['decisions'][0]
        self.assertEqual(my['state'],'REVOKED')
        self.assertNotIn('reporter_id',my)
        self.assertNotIn('evidence',my)
        self.assertEqual(len(self.other.call('/moderation/staff')[1]['audit']),3)

    def test_attendance_confirmation_requires_membership_and_resets_when_rescheduled(self):
        path=f'/activities/{self.id}'
        self.assertEqual(self.member.call(path+'/rsvp','POST',{'confirmed':True})[0],403)
        self.review(self.apply(self.member))
        self.assertEqual(self.member.call(path+'/rsvp','POST',{'confirmed':True})[0],200)
        self.assertTrue(self.member.call(path)[1]['my_rsvp'])
        self.assertTrue(next(p for p in self.host.call(path)[1]['participations'] if p['role']!='HOST')['rsvp'])
        shifted={key:(server.date_value(self.payload[key])+timedelta(hours=1)).isoformat() for key in ('start','end','deadline')}
        self.assertEqual(self.host.call(path,'PATCH',self.payload|shifted)[0],200)
        self.assertFalse(self.member.call(path)[1]['my_rsvp'])
        self.assertEqual(self.host.call(path+'/report','POST',{'subject_id':self.member.call('/me')[1]['user']['id'],'kind':'no_show','description':'未查證'})[0],409)
        self.assertEqual(self.host.call(path)[1]['host_reliability']['confirmed_absences'],0)


    def test_chat_membership_announcement_deduplication_and_message_report(self):
        route=f'/activities/{self.id}/chat'
        key='09982cda-10ab-46e8-92b5-6722b176175c'
        notice={'kind':'announcement','message':'集合點改到第二入口','request_id':key}
        self.assertEqual(self.member.call(route)[0],403)
        self.review(self.apply(self.member))
        self.assertEqual(self.member.call(route,'POST',notice)[0],403)
        self.assertEqual(self.other.call(route)[0],403)
        code,item=self.host.call(route,'POST',notice)
        self.assertEqual(code,200,item)
        self.assertEqual(self.host.call(route,'POST',notice)[1]['id'],item['id'])
        self.assertEqual(self.host.call(route,'POST',notice|{'message':'不同內容'})[0],409)
        self.assertEqual(self.member.call(route+'/pin','PATCH',{'message_id':item['id']})[0],403)
        self.assertEqual(self.host.call(route+'/pin','PATCH',{'message_id':item['id']})[0],200)
        self.assertEqual(self.member.call(route)[1]['pinned']['body'],notice['message'])
        self.assertEqual(sum('有新公告' in x['text'] for x in self.member.call('/notifications')[1]['notifications']),1)
        self.assertEqual(self.member.call(f'/activities/{self.id}/report','POST',{
            'kind':'misinformation','description':'公告有疑義','message_id':item['id']
        })[0],200)
        self.assertEqual(self.host.call(f'/activities/{self.id}','PATCH',{'status':'CANCELLED'})[0],200)
        self.assertEqual(self.member.call(route)[0],200)
        self.assertEqual(self.host.call(route,'POST',notice)[0],409)

    def test_calendar_and_conflict_only_include_members_own_active_timed_events(self):
        self.review(self.apply(self.member))
        month=self.payload['start'][:7]
        self.assertEqual(len(self.member.call('/calendar?month='+month)[1]['items']),1)
        self.assertEqual(self.other.call('/calendar?month='+month)[1]['items'],[])
        code,same_time=self.host.call('/activities','POST',self.payload|{'title':'時間重疊測試'})
        self.assertEqual(code,200,same_time)
        self.assertEqual([x['id'] for x in self.member.call(f'/activities/{same_time["id"]}')[1]['schedule_conflicts']],[self.id])
        self.assertEqual(self.other.call(f'/activities/{same_time["id"]}')[1]['schedule_conflicts'],[])
        self.assertEqual(self.host.call(f'/activities/{self.id}','PATCH',{'status':'CANCELLED'})[0],200)
        self.assertEqual(self.member.call('/calendar?month='+month)[1]['items'],[])

    def test_chat_unread_position_and_announcement_only_are_member_scoped(self):
        self.review(self.apply(self.member))
        route=f'/activities/{self.id}/chat'
        def send(client, message, kind='chat'):
            status,result=client.call(route,'POST',{'kind':kind,'message':message,'request_id':str(uuid4())})
            self.assertEqual(status,200,result)
            return result['id']
        def notices(prefix):
            items=self.member.call('/notifications')[1]['notifications']
            return [item for item in items if (item['event_key'] or '').startswith(prefix)]
        first=send(self.host,'第一則')
        second=send(self.host,'第二則')
        send(self.member,'自己的訊息不計入未讀')
        self.assertEqual(len(notices('chat:')),1)
        self.assertEqual(self.member.call('/dashboard?tab=joined')[1]['items'][0]['chat_unread'],2)
        summary=f'/chat/unread?activities={self.id}'
        self.assertEqual(self.member.call(summary)[1]['unread'],{str(self.id):2})
        self.assertEqual(self.other.call(summary)[1]['unread'],{})
        self.assertEqual(self.other.call(route+'/read','PATCH',{'message_id':first})[0],403)
        self.assertEqual(self.member.call(route+'/read','PATCH',{'message_id':2147483647})[0],404)
        self.assertEqual(self.member.call(route+'/read','PATCH',{'message_id':first})[1]['first_unread_id'],second)
        resumed=self.member.call(route+'?from_unread=1')[1]
        self.assertEqual(resumed['messages'][0]['id'],second)
        self.assertEqual(resumed['next_before'],second)
        self.assertEqual(self.member.call(route+'/read','PATCH',{'message_id':second})[1]['unread'],0)
        self.assertTrue(notices('chat:')[0]['read'])
        self.assertEqual(self.member.call(route+'/read','PATCH',{'message_id':first})[1]['last_read_id'],second)

        self.assertEqual(self.member.call(route+'/state','PATCH',{'announcements_only':True})[0],200)
        regular=send(self.host,'照常出現在聊天室')
        notice=send(self.host,'集合點更新','announcement')
        self.assertEqual(len(notices('chat:')),1)
        self.assertEqual(len(notices('announcement:')),1)
        view=self.member.call(route+'?from_unread=1')[1]
        self.assertTrue(view['announcements_only'])
        self.assertEqual(view['first_unread_id'],regular)
        self.assertEqual(view['last_read_id'],second)
        self.assertEqual([message['id'] for message in view['messages']],[regular,notice])
        self.assertFalse(self.host.call(route)[1]['announcements_only'])

    def test_chat_open_starts_at_oldest_unread_before_latest_page(self):
        self.review(self.apply(self.member))
        route=f'/activities/{self.id}/chat'
        host=self.host.call('/me')[1]['user']['id']
        with server.connect() as db:
            for n in range(45):
                db.execute("""INSERT INTO activity_messages(activity_id,member_id,kind,body,created,request_id)
                    VALUES(?,?,'chat',?,?,?)""",(self.id,host,str(n),server.stamp(),str(uuid4())))
        latest=self.member.call(route)[1]
        self.assertEqual(latest['messages'][0]['body'],'5')
        first=self.member.call(route+'?from_unread=1')[1]
        self.assertEqual(first['messages'][0]['body'],'0')
        self.assertTrue(first['has_newer'])
        rest=self.member.call(route+'?after='+str(first['messages'][-1]['id']))[1]
        self.assertEqual([message['body'] for message in rest['messages']],list(map(str,range(40,45))))
        self.assertFalse(rest['has_newer'])

    def test_activity_card_preparation_round_trip_and_defaults(self):
        fields={'beginner_friendly':True,'equipment':'  自備球拍  ','fee_per_person':150,'fee_details':'含場地費，現場付現'}
        route=f'/activities/{self.id}'
        code,activity=self.host.call(route,'PATCH',self.payload|fields)
        self.assertEqual(code,200,activity)
        self.assertTrue(activity['beginner_friendly'])
        self.assertEqual(activity['equipment'],'自備球拍')
        self.assertEqual(activity['fee_details'],fields['fee_details'])
        self.assertEqual(activity['fee_per_person'],150)
        self.assertEqual(self.host.call(route,'PATCH',self.payload|{'title':'更名'})[1]['equipment'],'自備球拍')
        self.assertEqual(self.host.call('/activities','POST',self.payload|{'beginner_friendly':'yes'})[0],400)
        self.assertEqual(self.host.call('/activities','POST',self.payload|{'equipment':'鞋'*101})[0],400)
        card=next(item for item in self.other.call('/activities')[1]['activities'] if item['id']==self.id)
        self.assertEqual(card['equipment'],'自備球拍')
        code,copied=self.host.call(route+'/copy','POST',self.payload|{'copy_confirmed':True})
        self.assertEqual(code,200,copied)
        self.assertTrue(copied['beginner_friendly'])
        self.assertEqual(copied['fee_details'],fields['fee_details'])

    def test_today_is_private_and_uses_taipei_day_and_active_participation(self):
        clock=server.date_value('2026-12-01T23:10:00+08:00')
        def create(title,start,end):
            code,result=self.host.call('/activities','POST',self.payload|{'title':title,'start':start,'end':end,
                'deadline':'2026-12-01T23:12:00+08:00'})
            self.assertEqual(code,200,result)
            return result['id']
        with patch('server.now',return_value=clock):
            later=create('明日場','2026-12-02T00:01+08:00','2026-12-02T02:00+08:00')
            first=create('今日場','2026-12-01T23:20+08:00','2026-12-02T01:00+08:00')
            path='/dashboard/today'
            self.assertEqual(Client(self.base).call(path)[0],401)
            self.assertIsNone(self.member.call(path)[1]['activity'])
            for aid in (later,first):
                endpoint=f'/activities/{aid}'
                self.assertEqual(self.member.call(endpoint+'/apply','POST',{})[0],200)
                self.assertEqual(self.review(self.member.call(endpoint)[1]['my_applications'][0]['id'])[0],200)
            today=self.member.call(path)[1]['activity']
            self.assertEqual(today['id'],first)
            self.assertTrue(today['checkin_available'])
            self.assertEqual(today['role'],'MEMBER')
            self.assertEqual(self.host.call(path)[1]['activity']['role'],'HOST')
            self.assertIsNone(self.other.call(path)[1]['activity'])
            self.assertEqual(self.host.call(f'/activities/{first}','PATCH',{'status':'CANCELLED'})[0],200)
            self.assertIsNone(self.member.call(path)[1]['activity'])


    def test_late_cancellation_releases_seat_without_trust_penalty(self):
        endpoint=f'/activities/{self.id}'
        self.assertEqual(self.host.call(endpoint,'PATCH',self.payload|{'cancel_notice_minutes':2880})[0],200)
        self.review(self.apply(self.member))
        person=self.member.call(endpoint)[1]['my_participation']
        self.assertEqual(self.member.call(f'/participations/{person["id"]}/leave','POST',{})[0],200)
        history=self.member.call('/dashboard?tab=participations')[1]['items'][0]
        self.assertEqual(history['exit_timing'],'LATE')
        self.assertIsNotNone(history['exited_at'])
        self.assertEqual(self.host.call(endpoint)[1]['remaining'],1)
        self.assertEqual(self.member.call('/moderation/mine')[1]['decisions'],[])
        shifted={key:(server.date_value(self.payload[key])+timedelta(days=1)).isoformat() for key in ('start','end','deadline')}
        code,item=self.host.call(endpoint,'PATCH',self.payload|shifted)
        self.assertEqual(code,200,item)
        self.assertIsNotNone(item['rescheduled_at'])
        self.assertEqual(item['cancel_notice_minutes'],2880)
        self.assertTrue(self.member.call(endpoint)[1]['joinable'])

    def test_static_asset_revalidates_and_html_stays_uncached(self):
        for asset, content_type in (('/quick_create.css', 'text/css'), ('/motion_preferences.js', 'text/javascript')):
            with self.subTest(asset=asset):
                with urllib.request.urlopen(self.base+asset) as response:
                    etag=response.headers.get('ETag')
                    self.assertTrue(etag)
                    self.assertEqual(response.headers['Cache-Control'],'no-cache')
                    self.assertEqual(response.headers.get_content_type(),content_type)
                request=urllib.request.Request(self.base+asset,headers={'If-None-Match':etag})
                with self.assertRaises(urllib.error.HTTPError) as error:
                    urllib.request.urlopen(request)
                self.assertEqual(error.exception.code,304)
                self.assertEqual(error.exception.read(),b'')
        with urllib.request.urlopen(self.base+'/') as response:
            self.assertEqual(response.headers['Cache-Control'],'no-store')



if __name__ == '__main__':
    unittest.main(verbosity=2)
