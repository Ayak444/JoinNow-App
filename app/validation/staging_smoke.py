"""Run real HTTP checks against a disposable Docker/Caddy environment on this computer."""
import argparse
import http.cookiejar
import json
import secrets
import ssl
import subprocess
import tempfile
from datetime import datetime, timedelta, timezone
from pathlib import Path
import urllib.error
import urllib.request


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--revision',required=True)
    options=parser.parse_args()
    root=Path(__file__).resolve().parents[2]
    name='joinnow-rcqa-'+secrets.token_hex(4)
    base='https://localhost:8443'
    results={'scope':'Disposable local Docker with Caddy TLS and synthetic SQLite accounts',
             'revision':options.revision,'checks':[]}
    with tempfile.TemporaryDirectory(prefix='joinnow-staging-') as temp:
        directory=Path(temp)
        config=directory/'runtime.json'
        config.write_text(json.dumps({'services':{'web':{'environment':{
            'JOINNOW_REVISION':options.revision,'JOINNOW_MAIL_MODE':'disabled'}}}}))
        compose=['docker','compose','-p',name,'-f',str(root/'compose.qa.yaml'),'-f',str(config)]
        def call_docker(*args,**kwargs):
            return subprocess.run(compose+list(args),cwd=root,check=True,**kwargs)
        try:
            call_docker('up','-d','--build','--wait','--wait-timeout','90')
            ca=directory/'ca.pem'
            ca.write_bytes(call_docker('exec','-T','proxy','cat','/data/caddy/pki/authorities/local/root.crt',
                                       capture_output=True).stdout)
            context=ssl.create_default_context(cafile=str(ca))
            def client():
                return urllib.request.build_opener(urllib.request.HTTPSHandler(context=context),
                    urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
            def req(browser,path,method='GET',data=None,status=200):
                request=urllib.request.Request(base+path,method=method,data=json.dumps(data).encode() if data is not None else None,
                    headers={'Content-Type':'application/json','X-JoinNow':'1','Origin':base})
                try:response=browser.open(request,timeout=12)
                except urllib.error.HTTPError as error:response=error
                with response:
                    assert response.status==status,(path,response.status,status)
                    return dict(response.headers),json.load(response)
            def checked(name):
                results['checks'].append({'name':name,'result':'PASS'})
            guest,host,participant,staff=(client() for _ in range(4))
            for path in ('/healthz','/readyz'):
                assert req(guest,path)[1]['ok']
                checked(path)
            assert req(guest,'/versionz')[1]['revision']==options.revision
            checked('revision')
            password=secrets.token_urlsafe(14)
            for browser,role in ((host,'host'),(participant,'participant'),(staff,'moderator')):
                account={'name':role,'email':role+'@staging.example.test','password':password}
                req(browser,'/api/register','POST',account)
                req(browser,'/api/logout','POST',{})
                headers,data=req(browser,'/api/login','POST',account)
                assert all(x in headers['Set-Cookie'] for x in ('Secure','SameSite=Strict','HttpOnly'))
                if role=='moderator':
                    call_docker('exec','-T','web','python','manage_roles.py',str(data['user']['id']),'MODERATOR',
                                stdout=subprocess.DEVNULL)
            checked('registration, login and secure cookies')
            start=datetime.now(timezone(timedelta(hours=8)))+timedelta(days=3)
            event={'title':'Isolated release smoke','description':'Synthetic activity','category':'其他','location':'測試場所',
                   'start':start.isoformat(),'end':(start+timedelta(hours=2)).isoformat(),
                   'deadline':(start-timedelta(hours=1)).isoformat(),'urgency':'soon','capacity':4}
            aid=req(host,'/api/activities','POST',event)[1]['id']
            assert any(row['id']==aid for row in req(guest,'/api/activities?q=Isolated')[1]['activities'])
            checked('activity publication and anonymous exploration')
            url=f'/api/activities/{aid}'
            assert not req(participant,url+'/apply','POST',{})[1]['joined']
            application=req(participant,url)[1]['my_applications'][0]['id']
            req(host,f'/api/applications/{application}/review','POST',{'decision':'ACCEPTED'})
            pid=req(participant,url)[1]['my_participation']['id']
            assert req(participant,'/api/notifications/summary')[1]['unread']>0
            req(participant,f'/api/participations/{pid}/leave','POST',{})
            assert req(participant,url)[1]['remaining']==3
            checked('application approval, notification and removal')
            cid=req(participant,url+'/report','POST',{'kind':'harassment','description':'Synthetic test report'})[1]['id']
            req(participant,'/api/moderation/staff',status=403)
            assert any(row['id']==cid for row in req(staff,'/api/moderation/staff')[1]['cases'])
            req(staff,f'/api/moderation/cases/{cid}/review','POST',{'decision':'DISMISSED','reason':'Synthetic release smoke'})
            checked('moderator access, review and member isolation')
            req(host,url,'PATCH',{'status':'CANCELLED'})
            assert req(guest,url)[1]['status']=='CANCELLED'
            checked('host cancellation')
        finally:
            subprocess.run(compose+['down','-v'],cwd=root,check=False)
            options.output.parent.mkdir(parents=True,exist_ok=True)
            options.output.write_text(json.dumps(results,indent=2,ensure_ascii=False),encoding='utf-8')
    print(json.dumps(results))


if __name__=='__main__':
    main()
