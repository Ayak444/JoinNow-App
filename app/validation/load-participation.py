"""Mixed activity load on a disposable SQLite database and a loopback HTTP server."""
import argparse
import base64
import concurrent.futures
from datetime import timedelta
import hashlib
import json
import math
import os
from pathlib import Path
import tempfile
import threading
import time
import urllib.request


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,required=True)
    args=parser.parse_args()
    if os.environ.get('JOINNOW_DATABASE_BACKEND','sqlite')!='sqlite' or os.environ.get('RENDER')=='true':
        parser.error('The benchmark requires local SQLite.')
    import sys
    sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
    import server
    import polls
    activities=500
    workers=10
    cycles=5
    with tempfile.TemporaryDirectory(prefix='joinnow-load-') as work:
        server.DB_PATH=Path(work)/'test.db'
        server.initialize()
        start=(server.now()+timedelta(days=4)).replace(hour=18,minute=0,second=0,microsecond=0)
        deadline=(start-timedelta(days=1)).isoformat()
        options=[{'start':(start+timedelta(days=d)).isoformat(),'finish':(start+timedelta(days=d,hours=2)).isoformat()}
                 for d in (0,1)]
        tokens=['benchmark-'+str(n) for n in range(1,workers*2+2)]
        image='iVBORw0KGgoAAAANSUhEUgAAAAkAAAAFCAIAAAAYMVE8AAAAE0lEQVR4nGNkaGDABZhwytBGDgBISACKoCTw6wAAAABJRU5ErkJggg=='
        from media import normalized
        jpeg=normalized({'type':'image/png','content':image})
        with server.connect() as db:
            members=[]
            for i,token in enumerate(tokens):
                uid=db.execute('INSERT INTO members(name,email,password) VALUES(?,?,?)',
                               ('Synthetic',f'benchmark-{i}@example.test','unused')).lastrowid
                db.execute('INSERT INTO sessions(token,member_id,expires) VALUES(?,?,?)',
                           (hashlib.sha256(token.encode()).hexdigest(),uid,time.time()+3600))
                members.append(uid)
            host=members[0]
            used=[]
            for i in range(activities):
                a=server.publish_activity(db,{'id':host},dict(title=f'Fixture {i}',category='其他',
                   description='Synthetic benchmark',start='',end='',deadline=deadline,location='測試',
                   urgency='soon',capacity=2),follow=False)
                if i<workers*cycles:
                    used.append(a['id'])
                    polls.configure(db,a,options,server.now())
                    db.execute('INSERT INTO activity_covers VALUES(?,?,?)',(a['id'],jpeg,server.stamp()))
        http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        threading.Thread(target=http.serve_forever,daemon=True).start()
        base=f'http://127.0.0.1:{http.server_port}/api'
        samples=[]
        error_types=[]
        barrier=threading.Barrier(workers)
        def call(kind,url,token,method='GET',payload=None):
            started=time.perf_counter()
            request=urllib.request.Request(base+url,method=method,
                data=json.dumps(payload).encode() if payload is not None else None,
                headers={'Cookie':'session='+token,'Content-Type':'application/json','X-JoinNow':'1'})
            with urllib.request.urlopen(request,timeout=25) as reply:
                result=json.load(reply)
            samples.append((kind,time.perf_counter()-started))
            return result
        def worker(i):
            first,later=tokens[1+2*i:3+2*i]
            barrier.wait()
            for aid in used[i*cycles:(i+1)*cycles]:
                path=f'/activities/{aid}'
                try:
                    assert not call('apply',path+'/apply',first,'POST',{})['joined']
                    application=call('detail',path,first)['my_applications'][0]['id']
                    call('approve',f'/applications/{application}/review',tokens[0],'POST',{'decision':'ACCEPTED'})
                    state=call('poll',path+'/poll',first)
                    call('vote',path+'/poll/vote',first,'POST',{'revision':state['revision'],
                        'start':state['options'][0]['start'],'answer':'maybe'})
                    wid=call('wait',path+'/waitlist',later,'POST',{})['id']
                    call('wait-review',f'/waitlist/{wid}/review',tokens[0],'POST',{'decision':'APPROVED'})
                    pid=call('detail',path,first)['my_participation']['id']
                    call('leave',f'/participations/{pid}/leave',first,'POST',{})
                    assert call('notifications','/notifications/summary',later)['unread']>0
                    call('accept',f'/waitlist/{wid}/accept',later,'POST',{})
                    file=call('cover',path+'/cover',later)
                    assert file['type']=='image/jpeg' and base64.b64decode(file['content']).startswith(b'\xff\xd8')
                    detail=call('detail',path,later)
                    assert detail['confirmed']==2 and detail['remaining']==0
                except Exception as error:
                    error_types.append(type(error).__name__)
        cpu=time.process_time()
        started=time.perf_counter()
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
                list(pool.map(worker,range(workers)))
        finally:
            http.shutdown()
            http.server_close()
        elapsed=time.perf_counter()-started
        with server.connect() as db:
            over_limit=db.execute("""SELECT COUNT(*) FROM activities a WHERE
                (SELECT COUNT(*) FROM participations p WHERE p.activity_id=a.id AND p.status='ACTIVE')>a.capacity""").fetchone()[0]
            votes=db.execute('SELECT COUNT(*) FROM poll_votes').fetchone()[0]
            offers=db.execute("SELECT COUNT(*) FROM waitlist_entries WHERE status='JOINED'").fetchone()[0]
    def pct(durations,q):
        return round(durations[math.ceil(len(durations)*q)-1],4) if durations else None
    timing={}
    for kind in sorted({which for which,_ in samples}):
        durations=sorted(t for which,t in samples if which==kind)
        timing[kind]={'requests':len(durations),'p50':pct(durations,.5),'p95':pct(durations,.95),'p99':pct(durations,.99)}
    result={'scope':'Local HTTP and temporary SQLite','activities':activities,'workers':workers,
            'requests':len(samples),'request_rate':round(len(samples)/elapsed,2),'process_cpu_seconds':round(time.process_time()-cpu,3),
            'timing_seconds':timing,'errors':error_types,'over_capacity':over_limit,'votes':votes,'joined_offers':offers,
            'passed':not error_types and over_limit==0 and votes==offers==workers*cycles}
    args.output.write_text(json.dumps(result,indent=2),encoding='utf8')
    print(json.dumps(result))
    return 0 if result['passed'] else 1


if __name__=='__main__':
    raise SystemExit(main())
