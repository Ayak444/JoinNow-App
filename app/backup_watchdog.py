"""Read-only artifact freshness audit. No database or mail-provider credentials."""
from datetime import datetime,timezone
import argparse
import json
import os
import time
import urllib.request

REPOSITORY='Ayak444/JoinNow-App'

def audit(read,now=None,max_age_hours=30):
    now=time.time() if now is None else now
    if not 1<=max_age_hours<=168:raise ValueError('Invalid freshness threshold')
    repo=read('')
    if not repo.get('private') or repo.get('full_name')!=REPOSITORY:
        return {'ok':False,'reason':'private_repository_required'}
    latest=read('/actions/workflows/offsite-backup.yml/runs?per_page=1')['workflow_runs']
    if latest and latest[0]['status']=='completed' and latest[0]['conclusion']!='success':
        return {'ok':False,'reason':'latest_backup_failed'}
    runs=read('/actions/workflows/offsite-backup.yml/runs?status=success&per_page=1')['workflow_runs']
    if not runs:return {'ok':False,'reason':'no_successful_backup'}
    run_id=int(runs[0]['id'])
    artifacts=read('/actions/runs/'+str(run_id)+'/artifacts')['artifacts']
    matches=[a for a in artifacts if a['name']=='joinnow-encrypted-'+str(run_id) and not a['expired'] and a['size_in_bytes']>0]
    if len(matches)!=1:return {'ok':False,'reason':'backup_artifact_missing_or_expired'}
    artifact=matches[0]
    created=datetime.fromisoformat(artifact['created_at'].replace('Z','+00:00'))
    if created.tzinfo is None:raise ValueError('Artifact timestamp must include timezone')
    age=now-created.timestamp()
    if age < -300:return {'ok':False,'reason':'invalid_future_timestamp'}
    result={'ok':age<=max_age_hours*3600,'reason':'fresh' if age<=max_age_hours*3600 else 'stale_backup','age_hours':round(max(age,0)/3600,3),'maximum_age_hours':max_age_hours,'run_id':run_id,'artifact_id':artifact['id'],'checked_at_utc':datetime.fromtimestamp(now,timezone.utc).isoformat()}
    return result

def main(argv=None):
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--max-age-hours',type=int,default=30);args=parser.parse_args(argv)
    try:
        token=os.environ['GITHUB_TOKEN']
        if os.environ.get('GITHUB_REPOSITORY',REPOSITORY)!=REPOSITORY:raise ValueError('Unexpected repository')
        def read(path):
            request=urllib.request.Request('https://api.github.com/repos/'+REPOSITORY+path,headers={'Authorization':'Bearer '+token,'Accept':'application/vnd.github+json','X-GitHub-Api-Version':'2026-03-10','User-Agent':'JoinNow-backup-watchdog'})
            with urllib.request.urlopen(request,timeout=20) as response:return json.load(response)
        result=audit(read,max_age_hours=args.max_age_hours)
    except Exception as error:result={'ok':False,'reason':'audit_unavailable','error_type':type(error).__name__}
    print(json.dumps(result));return 0 if result['ok'] else 1

if __name__=='__main__':raise SystemExit(main())
