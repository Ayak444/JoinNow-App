from datetime import timedelta
import concurrent.futures,hashlib,time,uuid
import unittest
import server,event_tools
import test_engagement as fixtures


class EventToolsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):fixtures.EngagementTests.setUpClass.__func__(cls)
    @classmethod
    def tearDownClass(cls):fixtures.EngagementTests.tearDownClass.__func__(cls)
    setUp=fixtures.EngagementTests.setUp
    detail=fixtures.EngagementTests.detail
    fill=fixtures.EngagementTests.fill

    def open_checkin(self):
        with server.connect() as db:db.execute('UPDATE activities SET start=?,end=? WHERE id=?',((server.now()+timedelta(minutes=30)).isoformat(),(server.now()+timedelta(hours=2)).isoformat(),self.aid))
    def ticket(self,client=None):
        code,result=(client or self.member).call(f'/activities/{self.aid}/ticket','POST',{})
        self.assertEqual(code,200,result);return result
    def series(self,**changes):
        data={**self.payload,'series':{'count':3,'interval_weeks':1},'request_id':uuid.uuid4().hex};data.update(changes)
        return data,self.host.call('/activity-series','POST',data)

    def test_ticket_requires_approved_active_member_and_window(self):
        self.assertEqual(self.other.call(f'/activities/{self.aid}/ticket','POST',{})[0],403)
        pid=self.fill();self.assertEqual(self.member.call(f'/activities/{self.aid}/ticket','POST',{})[0],409)
        self.open_checkin();ticket=self.ticket();self.assertIn('<svg',ticket['svg']);self.assertEqual(len(ticket['code']),12)
        with server.connect() as db:
            row=db.execute('SELECT * FROM checkin_tickets WHERE participation_id=?',(pid,)).fetchone()
            self.assertEqual(row['digest'],hashlib.sha256(ticket['code'].encode()).hexdigest());self.assertNotIn(ticket['code'],str(dict(row)))
        self.member.call(f'/participations/{pid}/leave','POST',{})
        self.assertEqual(self.host.call(f'/activities/{self.aid}/checkin/preview','POST',{'code':ticket['code']})[0],409)

    def test_preview_does_not_check_in_and_confirmation_is_idempotent(self):
        self.fill();self.open_checkin();ticket=self.ticket();path=f'/activities/{self.aid}/checkin/'
        self.assertEqual(self.other.call(path+'preview','POST',{'code':ticket['code']})[0],403)
        result=self.host.call(path+'preview','POST',{'code':ticket['code']})[1];self.assertEqual(result['name'],'夥伴1');self.assertFalse(result['checked_in'])
        self.assertIsNone(self.detail(self.member)['my_attendance'])
        first=self.host.call(path+'confirm','POST',{'code':ticket['code']})[1];self.assertFalse(first['already_checked_in'])
        second=self.host.call(path+'confirm','POST',{'code':ticket['code']})[1];self.assertTrue(second['already_checked_in'])
        self.assertEqual(self.detail(self.member)['my_attendance']['status'],'PRESENT')
        self.assertEqual(self.member.call(f'/activities/{self.aid}/ticket','POST',{})[0],409)

    def test_rotated_expired_foreign_and_malformed_codes_fail_closed(self):
        self.fill();self.open_checkin();old=self.ticket();new=self.ticket();path=f'/activities/{self.aid}/checkin/preview'
        for code in [old['code'],'bad','JOINNOW:CHECKIN:999999:'+new['code']]:self.assertIn(self.host.call(path,'POST',{'code':code})[0],(400,409))
        grouped='-'.join(new['code'][i:i+4] for i in range(0,12,4));self.assertEqual(self.host.call(path,'POST',{'code':grouped})[0],200)
        with server.connect() as db:db.execute('UPDATE checkin_tickets SET expires=?',(time.time()-1,))
        self.assertEqual(self.host.call(path,'POST',{'code':new['code']})[0],409)

    def test_manual_attendance_correction_invalidates_old_ticket(self):
        pid=self.fill();self.open_checkin();ticket=self.ticket();path=f'/activities/{self.aid}/checkin/'
        self.host.call(path+'confirm','POST',{'code':ticket['code']})
        self.host.call(f'/participations/{pid}/attendance','POST',{'status':'UNMARKED'})
        self.assertEqual(self.host.call(path+'confirm','POST',{'code':ticket['code']})[0],409)

    def test_concurrent_scan_records_attendance_only_once(self):
        self.fill();self.open_checkin();ticket=self.ticket()
        with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
            replies=list(pool.map(lambda _:self.host.call(f'/activities/{self.aid}/checkin/confirm','POST',{'code':ticket['code']}),range(2)))
        self.assertTrue(all(r[0]==200 for r in replies));self.assertEqual(sorted(r[1]['already_checked_in'] for r in replies),[False,True])
        notices=self.member.call('/notifications')[1]['notifications'];self.assertEqual(sum('QR 報到' in n['text'] for n in notices),1)

    def test_checkin_attempts_are_bounded(self):
        self.fill();self.open_checkin()
        with server.connect() as db:
            hostid=self.detail()['host_id']
            db.execute('INSERT OR REPLACE INTO auth_limits VALUES(?,?,?,?,?)',(f'qr-checkin:{hostid}:{self.aid}',None,120,time.time(),60))
        self.assertEqual(self.host.call(f'/activities/{self.aid}/checkin/preview','POST',{'code':'AAAAAAAAAAAA'})[0],429)

    def test_copy_is_explicit_private_and_does_not_inherit_members_or_history(self):
        self.fill();new={**self.payload,'title':'全新的相約','copy_confirmed':True}
        self.assertEqual(self.other.call(f'/activities/{self.aid}/copy','POST',new)[0],403)
        self.assertEqual(self.host.call(f'/activities/{self.aid}/copy','POST',self.payload)[0],400)
        code,result=self.host.call(f'/activities/{self.aid}/copy','POST',new);self.assertEqual(code,200,result)
        self.assertNotEqual(result['id'],self.aid)
        detail=self.host.call('/activities/'+str(result['id']))[1];self.assertEqual(detail['confirmed'],1);self.assertEqual(detail['applications'],[]);self.assertEqual(detail['waitlist'],[])
        self.assertEqual(self.detail()['confirmed'],2)

    def test_series_dates_independent_memberships_and_idempotent_publish(self):
        data,(code,result)=self.series();self.assertEqual(code,200,result)
        a=self.host.call('/activities/'+str(result['id']))[1];self.assertEqual(a['series']['count'],3)
        events=a['series']['events'];self.assertEqual(len(events),3)
        for index,event in enumerate(events):
            self.assertEqual(event['start'],(server.date_value(self.payload['start'])+timedelta(weeks=index)).isoformat(timespec='seconds'));self.assertEqual(event['confirmed'],1)
        replay=self.host.call('/activity-series','POST',data)[1];self.assertTrue(replay['replayed']);self.assertEqual(replay['id'],result['id'])
        with server.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM activities').fetchone()[0],4)
        self.assertEqual(self.member.call(f'/activities/{events[0]["id"]}/apply','POST',{})[0],200)
        second=self.member.call('/activities/'+str(events[1]['id']))[1];self.assertEqual(second['my_applications'],[]);self.assertIsNone(second['my_participation'])

    def test_series_failure_is_atomic_and_notifications_are_grouped(self):
        self.member.call('/follows','POST',{'category':'運動健身','following':True})
        for spec in [{'count':13,'interval_weeks':1},{'count':2,'interval_weeks':0},{'count':True,'interval_weeks':1}]:self.assertEqual(self.series(series=spec)[1][0],400)
        with server.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM activity_series').fetchone()[0],0)
        _,result=self.series();self.assertEqual(result[0],200)
        notices=self.member.call('/notifications')[1]['notifications'];self.assertEqual(sum('新系列' in n['text'] for n in notices),1)
        self.assertEqual(sum('有新活動' in n['text'] for n in notices),0)

    def test_series_edit_changes_only_selected_occurrence(self):
        _,(code,result)=self.series();self.assertEqual(code,200)
        events=self.host.call('/activities/'+str(result['id']))[1]['series']['events'];first,second=events[:2]
        self.host.call('/activities/'+str(first['id']),'PATCH',{**self.payload,'title':'只改這一場'})
        self.assertEqual(self.host.call('/activities/'+str(first['id']))[1]['title'],'只改這一場')
        self.assertEqual(self.host.call('/activities/'+str(second['id']))[1]['title'],self.payload['title'])


if __name__=='__main__':unittest.main()
