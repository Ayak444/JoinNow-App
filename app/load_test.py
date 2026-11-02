"""Reproducible 500-activity/20-client HTTP benchmark in an isolated DB."""
import concurrent.futures
from datetime import timedelta
import json
from pathlib import Path
import statistics
import tempfile
import threading
import time
import urllib.request
import argparse
import server

def main():
    p=argparse.ArgumentParser();p.add_argument('--output',type=Path,required=True);args=p.parse_args()
    with tempfile.TemporaryDirectory(dir=server.ROOT) as folder:
        server.DB_PATH=Path(folder)/'load.sqlite3';server.initialize();server.seed()
        with server.connect() as db:
            for n in range(500-6):
                start=server.now()+timedelta(days=2+n%20)
                cursor=db.execute('INSERT INTO activities(host_id,title,description,category,location,start,end,deadline,capacity,urgency,latitude,longitude) VALUES(1,?,?,?,?,?,?,?,?,?,?,?)',
                    (f'Load activity {n}','fixture','運動健身','campus',start.isoformat(),(start+timedelta(hours=2)).isoformat(),(start-timedelta(hours=1)).isoformat(),4,'soon',24.1795,120.6497))
                db.execute("INSERT INTO participations(activity_id,member_id,role) VALUES(?,1,'HOST')",(cursor.lastrowid,))
        http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler);threading.Thread(target=http.serve_forever,daemon=True).start();base=f'http://127.0.0.1:{http.server_port}'
        barrier=threading.Barrier(20)
        def client(n):
            barrier.wait();samples=[]
            for cycle in range(5):
                start=time.perf_counter()
                with urllib.request.urlopen(base+'/api/activities?page=1&page_size=12&category='+urllib.parse.quote('運動健身'),timeout=15) as response:data=json.load(response)
                assert len(data['activities'])<=12 and data['pagination']['total']>=494;samples.append(time.perf_counter()-start)
            return samples
        try:
            with concurrent.futures.ThreadPoolExecutor(max_workers=20) as pool:samples=sum(pool.map(client,range(20)),[])
        finally:http.shutdown();http.server_close()
    samples.sort();p95=samples[int(len(samples)*.95)-1];result={'activities':500,'clients':20,'requests':len(samples),'p95_seconds':round(p95,4),'maximum_seconds':round(max(samples),4),'mean_seconds':round(statistics.mean(samples),4),'target_seconds':3,'passed':p95<=3,'scope':'loopback HTTP; excludes public network and physical device latency'}
    args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(result,indent=2),encoding='utf-8');print(json.dumps(result));return 0 if result['passed'] else 1
if __name__=='__main__':raise SystemExit(main())
