import copy
from datetime import datetime,timezone
import unittest
from backup_watchdog import audit,REPOSITORY

class BackupWatchdogTests(unittest.TestCase):
    def setUp(self):
        self.now=datetime(2026,11,4,tzinfo=timezone.utc).timestamp()
        self.repo={'private':True,'full_name':REPOSITORY}
        self.latest=[{'id':12,'status':'completed','conclusion':'success'}]
        self.runs=copy.deepcopy(self.latest)
        self.artifacts=[{'id':34,'name':'joinnow-encrypted-12','expired':False,'size_in_bytes':20000,'created_at':'2026-11-03T23:00:00Z'}]
    def read(self,path):
        if not path:return self.repo
        if '/artifacts' in path:return {'artifacts':self.artifacts}
        return {'workflow_runs':self.runs if 'status=success' in path else self.latest}
    def check(self):return audit(self.read,now=self.now)
    def test_fresh_artifact_and_in_progress_next_backup(self):
        self.assertTrue(self.check()['ok']);self.assertEqual(self.check()['age_hours'],1)
        self.latest=[{'id':13,'status':'in_progress','conclusion':None}]
        self.assertTrue(self.check()['ok'])
    def test_stale_expired_missing_or_unrelated_artifact_fails(self):
        original=copy.deepcopy(self.artifacts)
        for patch in ({'created_at':'2026-11-01T00:00:00Z'},{'expired':True},{'size_in_bytes':0},{'name':'unrelated'},{'created_at':'2026-11-05T00:00:00Z'}):
            self.artifacts=[dict(original[0],**patch)];self.assertFalse(self.check()['ok'])
        self.artifacts=[];self.assertFalse(self.check()['ok'])
    def test_no_success_and_latest_failed_are_detected(self):
        self.runs=[];self.assertEqual(self.check()['reason'],'no_successful_backup')
        self.latest[0]['conclusion']='failure';self.assertEqual(self.check()['reason'],'latest_backup_failed')
    def test_public_or_wrong_repository_is_rejected(self):
        self.repo['private']=False;self.assertFalse(self.check()['ok'])
        self.repo.update(private=True,full_name='someone/else');self.assertFalse(self.check()['ok'])

if __name__=='__main__':unittest.main()
