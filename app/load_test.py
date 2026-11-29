"""Measure real search requests against an isolated SQLite database on loopback."""
import argparse
import concurrent.futures
from datetime import timedelta
import json
import math
import os
from pathlib import Path
import statistics
import tempfile
import threading
import time
import urllib.parse
import urllib.request


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',type=Path,required=True)
    parser.add_argument('--activities',type=int,choices=(500,5000,10000),default=500)
    parser.add_argument('--clients',type=int,default=20)
    parser.add_argument('--cycles',type=int,default=5)
    parser.add_argument('--distance',action='store_true')
    args=parser.parse_args()
    if not 1<=args.clients<=40 or not 1<=args.cycles<=200:
        parser.error('Use 1–40 clients and 1–200 cycles.')
    if os.environ.get('JOINNOW_DATABASE_BACKEND','sqlite')!='sqlite' or os.environ.get('RENDER')=='true':
        parser.error('This benchmark requires disposable local SQLite.')
    import server
    with tempfile.TemporaryDirectory() as folder:
        server.DB_PATH=Path(folder)/'load.sqlite3'
        server.initialize()
        server.seed()
        with server.connect() as db:
            count=db.execute('SELECT COUNT(*) FROM activities').fetchone()[0]
            for n in range(args.activities-count):
                start=server.now()+timedelta(days=2+n%20)
                cur=db.execute('INSERT INTO activities(host_id,title,description,category,location,start,end,deadline,capacity,urgency,latitude,longitude) VALUES(1,?,?,?,?,?,?,?,?,?,?,?)',
                    (f'Load activity {n}','fixture','運動健身','campus',start.isoformat(),(start+timedelta(hours=2)).isoformat(),(start-timedelta(hours=1)).isoformat(),4,'soon',24.1795,120.6497))
                db.execute("INSERT INTO participations(activity_id,member_id,role) VALUES(?,1,'HOST')",(cur.lastrowid,))
            assert db.execute('SELECT COUNT(*) FROM activities').fetchone()[0]==args.activities
        sql_samples=[]
        operation='radius_page' if args.distance and hasattr(server.pagination,'radius_page') else 'catalog'
        original=getattr(server.pagination,operation)
        def timed_catalog(*params, **kwargs):
            started=time.perf_counter()
            try:return original(*params, **kwargs)
            finally:sql_samples.append(time.perf_counter()-started)
        setattr(server.pagination,operation,timed_catalog)
        http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        threading.Thread(target=http.serve_forever,daemon=True).start()
        query={'page':1,'page_size':12,'category':'運動健身'}
        if args.distance:query.update(latitude=24.18,longitude=120.65,radius_km=10)
        url=f'http://127.0.0.1:{http.server_port}/api/activities?'+urllib.parse.urlencode(query)
        barrier=threading.Barrier(args.clients)
        def request():
            started=time.perf_counter()
            with urllib.request.urlopen(url,timeout=30) as response:data=json.load(response)
            assert len(data['activities'])==12 and data['pagination']['total']>=args.activities-count
            if args.distance:assert all(item['distance_km']<=10 for item in data['activities'] if not item['is_online'])
            return time.perf_counter()-started
        def client(_):
            barrier.wait()
            samples=[]
            for _ in range(args.cycles):
                try:samples.append(request())
                except (OSError,ValueError,AssertionError):samples.append(None)
            return samples
        try:
            first=request()
            sql_samples.clear()
            cpu=time.process_time()
            started=time.perf_counter()
            with concurrent.futures.ThreadPoolExecutor(max_workers=args.clients) as pool:
                all_samples=[s for batch in pool.map(client,range(args.clients)) for s in batch]
            elapsed=time.perf_counter()-started
            cpu=time.process_time()-cpu
        finally:
            http.shutdown()
            http.server_close()
            setattr(server.pagination,operation,original)
    samples=sorted(s for s in all_samples if s is not None)
    def pct(values,q):return round(sorted(values)[max(0,math.ceil(len(values)*q)-1)],4) if values else None
    result={'activities':args.activities,'clients':args.clients,'requests':len(all_samples),
            'scenario':'distance' if args.distance else 'category','errors':len(all_samples)-len(samples),
            'p50_seconds':pct(samples,.5),'p95_seconds':pct(samples,.95),'p99_seconds':pct(samples,.99),
            'maximum_seconds':max(samples,default=None),'mean_seconds':statistics.mean(samples) if samples else None,
            'first_request_seconds':round(first,4),'requests_per_second':round(len(samples)/elapsed,2),
            'process_cpu_seconds':round(cpu,3),'catalog_p95_seconds':pct(sql_samples,.95),
            'target_seconds':3,'passed':len(samples)==len(all_samples) and pct(samples,.95)<=3,
            'scope':'Loopback HTTP, SQLite. CPU includes client and server. Catalog time includes row conversion.'}
    args.output.parent.mkdir(parents=True,exist_ok=True)
    args.output.write_text(json.dumps(result,indent=2),encoding='utf-8')
    print(json.dumps(result))
    return 0 if result['passed'] else 1


if __name__=='__main__':
    raise SystemExit(main())
