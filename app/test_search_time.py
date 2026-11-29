from datetime import timedelta,timezone
from urllib.parse import urlencode
import unittest
import server
import test_server as fixtures
Client=fixtures.Client

class SearchTimeTests(unittest.TestCase):
    setUpClass=classmethod(fixtures.JoinNowTests.setUpClass.__func__)
    tearDownClass=classmethod(fixtures.JoinNowTests.tearDownClass.__func__)
    setUp=fixtures.JoinNowTests.setUp
    def results(self,path='/activities',**query):
        code,result=Client(self.base).call(path+'?'+urlencode(query))
        self.assertEqual(code,200,result)
        return result['recommendations' if path=='/recommendations' else 'activities']
    def test_partial_overlap_bounds_and_touching_edges(self):
        saved=self.host.call(f'/activities/{self.id}')[1]
        start,end=map(server.date_value,(saved['start'],saved['end']))
        for path in ('/activities','/recommendations'):
            self.assertEqual([a['id'] for a in self.results(path,**{'from':(start+timedelta(minutes=30)).isoformat(),'to':(end-timedelta(minutes=30)).isoformat()})],[self.id])
            self.assertEqual(self.results(path,**{'from':end.isoformat()}),[])
            self.assertEqual(self.results(path,**{'to':start.isoformat()}),[])
            self.assertEqual(len(self.results(path,**{'from':start.isoformat()})),1)
            self.assertEqual(len(self.results(path,**{'to':end.isoformat()})),1)
    def test_offsets_date_and_other_filters_are_combined(self):
        start,end=map(server.date_value,(self.payload['start'],self.payload['end']))
        q={'from':start.astimezone(timezone.utc).isoformat(),'to':end.astimezone(timezone.utc).isoformat(),'date':start.date().isoformat(),'category':'運動健身','min_remaining':1,'urgency':'urgent'}
        self.assertEqual(len(self.results(**q)),1)
        self.assertEqual(self.results(**(q|{'category':'其他'})),[])
        self.assertEqual(self.results(**(q|{'date':(end+timedelta(days=1)).date().isoformat()})),[])
    def test_cross_midnight_intersection_is_not_full_containment(self):
        start=server.date_value(self.payload['start']).replace(hour=23,minute=0,second=0,microsecond=0)
        end=start+timedelta(hours=3)
        with server.connect() as db:db.execute('UPDATE activities SET start=?,end=? WHERE id=?',(start.isoformat(),end.isoformat(),self.id))
        q={'from':(start+timedelta(hours=2)).isoformat(),'to':(start+timedelta(hours=4)).isoformat()}
        self.assertEqual(len(self.results(**q)),1)
        self.assertEqual(len(self.results(**(q|{'date':end.date().isoformat()}))),1)
        self.assertEqual(len(self.results(**(q|{'date':start.date().isoformat()}))),1)
    def test_invalid_bounds_rejected_even_when_no_results(self):
        start,end=self.payload['start'],self.payload['end']
        invalid=[{'from':'bad'},{'to':'bad'},{'from':end,'to':start},{'from':start,'to':start}]
        for path in ('/activities','/recommendations'):
            for q in invalid:
                code,result=Client(self.base).call(path+'?'+urlencode(q|{'q':'nothing-matches-this-search'}))
                self.assertEqual(code,400,result)
        self.assertEqual(len(self.results(**{'from':'','to':''})),1)

    def test_radius_pages_match_full_pipeline_for_boundary_online_and_unscheduled(self):
        fixtures = (
            ('Nearby', 0, 179.98, False, False),
            ('Across date line', 0, -179.99, False, False),
            ('Rounded to limit but outside', 0, -179.91004, False, False),
            ('Outside radius', 0, 178, False, False),
            ('Unknown coordinates', None, None, False, False),
            ('Online', None, None, True, False),
            ('Pending', 0, 179.99, False, True),
        )
        for title, latitude, longitude, online, pending in fixtures:
            payload = self.payload | dict(title=title, latitude=latitude, longitude=longitude, is_online=online)
            if pending:
                payload.update(time_pending=True, start='', end='')
            code, body = self.host.call('/activities', 'POST', payload)
            self.assertEqual(code, 200, body)
        client = Client(self.base)
        for sort in ('time', 'distance'):
            for include_online in ('0', '1'):
                query = dict(latitude=0, longitude=180, radius_km=10, category='運動健身',
                             sort=sort, include_online=include_online, page_size=2)
                for page in (1, 2, 8):
                    params = query | {'page':page}
                    fast = client.call('/activities?'+urlencode(params))
                    full = client.call('/activities?'+urlencode(params | {'open':'0'}))
                    self.assertEqual(fast[0], 200, fast)
                    self.assertEqual(fast, full)
                    self.assertEqual(fast[1]['meta']['unknown_coordinates_excluded'], 2)
                    self.assertEqual(fast[1]['pagination']['total'], 3 + int(include_online))

if __name__=='__main__':unittest.main(verbosity=2)
