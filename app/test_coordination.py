import base64
import concurrent.futures
import io
from datetime import timedelta
import uuid
from unittest import TestCase
from unittest.mock import patch

from PIL import Image
import server
import test_server as fixtures
from test_server import Client


def picture():
    output=io.BytesIO()
    image=Image.new('RGB',(32,24),'green')
    exif=Image.Exif()
    exif[270]='private description'
    image.save(output,'JPEG',exif=exif)
    return {'type':'image/jpeg','content':base64.b64encode(output.getvalue()).decode()}


class CoordinationTests(TestCase):
    setUpClass=classmethod(fixtures.JoinNowTests.setUpClass.__func__)
    tearDownClass=classmethod(fixtures.JoinNowTests.tearDownClass.__func__)
    setUp=fixtures.JoinNowTests.setUp
    apply=fixtures.JoinNowTests.apply
    review=fixtures.JoinNowTests.review

    def poll(self):
        start=(server.now()+timedelta(days=2)).replace(hour=23,minute=0,second=0,microsecond=0)
        slots=[{'start':(start+timedelta(days=d)).isoformat(),'finish':(start+timedelta(days=d,hours=2)).isoformat()} for d in (0,1)]
        body=self.payload|dict(start='',end='',time_pending=True,poll_options=slots)
        code,a=self.host.call('/activities','POST',body)
        self.assertEqual(code,200,a)
        path=f'/activities/{a["id"]}'
        self.assertEqual(self.member.call(path+'/apply','POST',{})[0],200)
        application=self.member.call(path)[1]['my_applications'][0]['id']
        self.assertEqual(self.review(application)[0],200)
        return path,slots

    def test_vote_privacy_retries_finalization_and_notifications(self):
        path,slots=self.poll()
        url=path+'/poll'
        self.assertEqual(Client(self.base).call(url)[0],401)
        self.assertEqual(self.other.call(url)[0],403)
        state=self.member.call(url)[1]
        self.assertEqual(len(state['options']),2)
        base={'revision':state['revision'],'start':slots[0]['start']}
        for answer in ('no','maybe','maybe'):
            self.assertEqual(self.member.call(url+'/vote','POST',base|{'answer':answer})[0],200)
        self.assertEqual(self.host.call(url)[1]['options'][0]['counts'],{'yes':0,'maybe':1,'no':0})
        self.assertIsNone(self.host.call(url)[1]['options'][0]['answer'])
        self.assertEqual(self.member.call(url+'/finalize','POST',base)[0],403)
        with concurrent.futures.ThreadPoolExecutor(2) as pool:
            codes=list(pool.map(lambda slot:self.host.call(url+'/finalize','POST',base|{'start':slot['start']})[0],slots))
        self.assertCountEqual(codes,[200,409])
        result=self.member.call(path)[1]
        self.assertIn(result['start'],[s['start'] for s in slots])
        self.assertFalse(result['my_rsvp'])
        self.assertEqual(result['confirmed'],2)
        self.assertEqual(self.member.call(url+'/vote','POST',base|{'answer':'yes'})[0],409)
        self.assertEqual(self.host.call(url+'/finalize','POST',base|{'start':result['start']})[0],200)
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM notifications WHERE event_key LIKE 'poll:%'").fetchone()[0],1)

    def test_option_edit_deletes_changed_votes_and_invalidates_previous_ballot(self):
        path,slots=self.poll()
        url=path+'/poll'
        rev=self.host.call(url)[1]['revision']
        args={'revision':rev,'start':slots[1]['start'],'answer':'yes'}
        self.assertEqual(self.member.call(url+'/vote','POST',args)[0],200)
        self.assertEqual(self.other.call(url,'POST',{'revision':rev,'options':slots})[0],403)
        self.assertEqual(self.host.call(url,'POST',{'revision':rev,'options':slots[:1]})[0],400)
        self.assertEqual(self.host.call(url,'POST',{'revision':rev,'options':[slots[0],slots[0]]})[0],400)
        self.assertEqual(self.host.call(url,'POST',{'revision':rev,'options':[slots[0],slots[1]|{'finish':slots[1]['start']}]})[0],400)
        extra=dict(start=(server.now()+timedelta(days=5)).isoformat(),finish=(server.now()+timedelta(days=6)).isoformat())
        self.assertEqual(self.host.call(url,'POST',{'revision':rev,'options':[extra,slots[0]]})[0],200)
        self.assertEqual(self.member.call(url+'/vote','POST',args)[0],409)
        with server.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM poll_votes').fetchone()[0],0)
        self.host.call(path,'PATCH',{'status':'CANCELLED'})
        self.assertFalse(self.host.call(url)[1]['open'])

    def test_poll_closing_time_and_zone(self):
        path,slots=self.poll()
        with server.connect() as db:
            db.execute('UPDATE activities SET deadline=? WHERE id=?',((server.now()-timedelta(minutes=1)).isoformat(),int(path.split('/')[-1])))
        url=path+'/poll'
        state=self.host.call(url)[1]
        self.assertFalse(state['open'])
        self.assertEqual(self.member.call(url+'/vote','POST',{'revision':state['revision'],'answer':'yes','start':slots[0]['start']})[0],409)
        import polls
        self.assertEqual(polls.instant('2027-03-14T03:30:00-04:00'),'2027-03-14T15:30:00+08:00')
        self.assertEqual(polls.instant('2027-03-14T01:30:00-05:00'),'2027-03-14T14:30:00+08:00')

    def test_cover_validation_replace_delete_and_failure_preserve_activity(self):
        path=f'/activities/{self.id}'
        url=path+'/cover'
        img=picture()
        self.assertEqual(self.member.call(url,'POST',img)[0],403)
        self.assertEqual(self.host.call(url,'POST',img)[0],200)
        for invalid in (img|{'type':'image/png'},img|{'content':'invalid'},img|{'type':'image/svg+xml'}):
            self.assertEqual(self.host.call(url,'POST',invalid)[0],400)
        # The server rejects a declared oversize before reading the body.
        self.assertEqual(self.host.call(url,'POST',headers={'Content-Length':'2800100','X-JoinNow':'1'})[0],413)
        saved=Client(self.base).call(url)[1]
        self.assertEqual(saved['type'],'image/jpeg')
        with Image.open(io.BytesIO(base64.b64decode(saved['content']))) as sanitized:
            self.assertFalse(sanitized.getexif())
        with patch.dict('os.environ',{'JOINNOW_DISABLE_UPLOADS':'1'}):
            self.assertEqual(self.host.call(url,'POST',img)[0],503)
        self.assertTrue(self.host.call(path)[1]['has_cover'])
        self.assertEqual(self.host.call(url,'POST',img)[0],200)
        self.assertEqual(self.host.call(url+'/remove','POST',{})[0],200)
        self.assertEqual(self.host.call(url)[0],404)

    def test_private_attachment_retention_and_audited_access(self):
        path=f'/activities/{self.id}'
        code,case=self.member.call(path+'/report','POST',{'description':'供隔離測試審查','kind':'harassment'})
        self.assertEqual(code,200,case)
        url=f'/moderation/cases/{case["id"]}/attachment'
        self.assertEqual(self.member.call(url,'POST',picture())[0],200)
        for viewer in [self.member,self.host,self.other]:
            self.assertIn(viewer.call(url)[0],(403,404))
        with server.connect() as db:db.execute("UPDATE members SET role='MODERATOR' WHERE email='user2@example.com'")
        self.assertEqual(self.other.call(url)[0],200)
        with server.connect() as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM moderation_audit WHERE action='attachment:viewed'").fetchone()[0],1)
            db.execute('UPDATE case_attachments SET expires=?',((server.now()-timedelta(minutes=1)).isoformat(),))
        self.assertEqual(self.other.call(url)[0],404)
        server.reminder_tick()
        with server.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM case_attachments').fetchone()[0],0)

    def test_block_bilateral_chat_filter_and_shared_seat(self):
        self.review(self.apply(self.member))
        path=f'/activities/{self.id}'
        host=self.host.call('/me')[1]['user']['id']
        member=self.member.call('/me')[1]['user']['id']
        for client in (self.host,self.member):
            self.assertEqual(client.call(path+'/chat','POST',{'message':'公開給同場者','request_id':str(uuid.uuid4())})[0],200)
        for _ in range(2):self.assertEqual(self.member.call(f'/blocks/{host}','POST',{})[0],200)
        self.assertEqual(self.host.call('/blocks')[1]['items'],[])
        self.assertEqual(len(self.member.call('/blocks')[1]['items']),1)
        for client in (self.host,self.member):
            self.assertEqual(len(client.call(path+'/chat')[1]['messages']),1)
            self.assertEqual(client.call(path)[1]['confirmed'],2)
        self.host.call(f'/blocks/{member}','POST',{})
        self.member.call(f'/blocks/{host}/remove','POST',{})
        self.assertEqual(len(self.member.call(path+'/chat')[1]['messages']),1)
        self.host.call(f'/blocks/{member}/remove','POST',{})
        self.assertEqual(len(self.member.call(path+'/chat')[1]['messages']),2)

    def test_block_enforced_on_new_enrollment_and_recommendations(self):
        host=self.host.call('/me')[1]['user']['id']
        self.other.call(f'/blocks/{host}','POST',{})
        self.assertEqual(self.other.call(f'/activities/{self.id}/apply','POST',{})[0],403)
        self.assertEqual(self.other.call('/activities')[1]['activities'],[])
        self.assertEqual(self.other.call('/recommendations')[1]['recommendations'],[])
        self.assertEqual(self.other.call(f'/activities/{self.id}')[0],200)

    def test_workspace_actions_follow_voting_and_rsvp(self):
        path,slots=self.poll()
        aid=int(path.split('/')[-1])
        actions=lambda client:client.call('/dashboard/actions')[1]['items']
        self.assertEqual([(x['id'],x['kind']) for x in actions(self.member)],[(aid,'poll')])
        self.assertEqual(actions(self.other),[])
        rev=self.member.call(path+'/poll')[1]['revision']
        for slot in slots:
            self.assertEqual(self.member.call(path+'/poll/vote','POST',{'revision':rev,'start':slot['start'],'answer':'yes'})[0],200)
        self.assertEqual(actions(self.member),[])
        self.assertEqual(self.host.call(path+'/poll/finalize','POST',{'revision':rev,'start':slots[0]['start']})[0],200)
        self.assertEqual([(x['id'],x['kind']) for x in actions(self.member)],[(aid,'rsvp')])
        self.assertEqual(self.member.call(path+'/rsvp','POST',{'confirmed':True})[0],200)
        self.assertEqual(actions(self.member),[])

    def test_metrics_opt_in_uses_aggregate_only_and_is_admin_only(self):
        self.assertFalse(self.member.call('/me')[1]['metrics'])
        self.assertEqual(self.member.call('/metrics/event','POST',{'event':'home'})[0],200)
        with server.connect() as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM product_metrics_daily').fetchone()[0],0)
        self.assertEqual(self.member.call('/metrics/settings','PATCH',{'enabled':True})[0],200)
        self.assertTrue(self.member.call('/me')[1]['metrics'])
        self.assertEqual(self.member.call('/metrics/event','POST',{'event':'search','details':'my email'})[0],400)
        for event in ('home','search','published'):
            self.assertEqual(self.member.call('/metrics/event','POST',{'event':event})[0],200)
        self.assertEqual(self.member.call('/metrics/admin')[0],403)
        self.assertEqual(self.member.call('/metrics/settings','PATCH',{'enabled':False})[0],200)
        self.member.call('/metrics/event','POST',{'event':'home'})
        with server.connect() as db:
            db.execute("UPDATE members SET role='ADMIN' WHERE email='user0@example.com'")
        status, result=self.host.call('/metrics/admin')
        self.assertEqual(status,200,result)
        self.assertEqual({x['event']:x['total'] for x in result['daily']},{'home':1,'search':1,'published':1})
        self.assertTrue(result['launch'])
        self.assertTrue(all(set(x)=={'day','event','total'} for x in result['daily']))

    def test_feedback_eligibility_window_and_low_sample(self):
        path=f'/activities/{self.id}'
        url=path+'/feedback'
        self.review(self.apply(self.member))
        self.assertEqual(self.member.call(url)[0],409)
        self.assertEqual(self.other.call(url)[0],403)
        with server.connect() as db:
            db.execute("UPDATE activities SET status='COMPLETED',end=? WHERE id=?",((server.now()-timedelta(days=1)).isoformat(),self.id))
        for label in ('good','poor','poor'):
            self.assertEqual(self.member.call(url,'POST',{'experience':label,'held':'yes','note':'私人意見'})[0],200)
        self.assertIsNone(self.host.call(url)[1]['mine'])
        self.assertIsNone(self.host.call(url)[1]['summary'])
        with server.connect() as db:
            self.assertEqual(db.execute('SELECT COUNT(*) FROM event_feedback').fetchone()[0],1)
            self.assertEqual(db.execute('SELECT COUNT(*) FROM moderation_cases').fetchone()[0],0)
            db.execute('UPDATE activities SET end=? WHERE id=?',((server.now()-timedelta(days=15)).isoformat(),self.id))
        self.assertIsNone(self.host.call(url)[1]['summary'])
        self.assertEqual(self.member.call(url,'POST',{'experience':'good','held':'yes'})[0],409)
