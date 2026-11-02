"""Opt-in local demo flow; creates a clearly named sample, never sends external mail."""
from datetime import timedelta
from test_server import Client
import server

if __name__=='__main__':
    import argparse
    parser=argparse.ArgumentParser(description='Create one demo notification flow on localhost.')
    parser.add_argument('--demo',action='store_true',required=True)
    parser.parse_args()
    host,member=Client('http://127.0.0.1:8000'),Client('http://127.0.0.1:8000')
    for client,email in [(host,'host@joinnow.local'),(member,'member@joinnow.local')]:
        code,result=client.call('/login','POST',{'email':email,'password':'JoinNow2026!'})
        assert code==200,'Requires the original local demonstration accounts.'
    title='通知驗收｜晚間羽球交流'
    hosted=host.call('/dashboard')[1]['hosted']
    if any(a['title']==title for a in hosted):
        print('Demo already exists; no duplicate messages created.')
        raise SystemExit(0)
    start=server.now()+timedelta(minutes=90)
    body={'title':title,'description':'本機通知驗收活動：確認申請、審核、地點異動與開始提醒。','category':'運動健身','location':'逢甲校園周邊','latitude':24.1795,'longitude':120.6497,'start':start.isoformat(),'end':(start+timedelta(hours=2)).isoformat(),'deadline':(start-timedelta(minutes=30)).isoformat(),'capacity':4,'urgency':'urgent'}
    code,a=host.call('/activities','POST',body);assert code==200,a
    aid=a['id']
    assert member.call(f'/activities/{aid}/apply','POST',{'message':'本機驗收：我會帶球拍。'})[0]==200
    detail=host.call(f'/activities/{aid}')[1]
    application=next(j for j in detail['applications'] if j['status']=='PENDING')
    assert host.call(f'/applications/{application["id"]}/review','POST',{'decision':'ACCEPTED'})[0]==200
    assert host.call(f'/activities/{aid}','PATCH',body|{'location':'逢甲校園周邊・集合點待確認'})[0]==200
    server.reminder_tick()
    print('Local demo created: approval, activity update, and scheduled reminder. No external delivery.')
