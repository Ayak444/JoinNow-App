"""Run real Chrome/Edge interactions against a disposable local JoinNow instance."""
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading

stage = Path(__file__).resolve().parent
app = stage.parent
sys.path.insert(0, str(app))
for key in list(os.environ):
    if key.startswith('JOINNOW_') or key in (
        'DATABASE_URL','GEMINI_API_KEY','OPENAI_API_KEY','BREVO_API_KEY','RENDER',
    ):
        os.environ.pop(key)
os.environ['JOINNOW_DATABASE_BACKEND']='sqlite'
import server

channel = sys.argv[1] if len(sys.argv)>1 else 'chrome'
with tempfile.TemporaryDirectory(prefix='master-qa-',) as tmp:
    server.DB_PATH=Path(tmp)/'qa.sqlite3'
    server.initialize()
    server.seed()
    with server.connect() as db:
        db.execute("INSERT INTO members(name,email,password,role) VALUES(?,?,?,'ADMIN')",
                   ('隔離案件管理員','audit-qa@joinnow.local',server.password_hash('JoinNow2026!')))
        from datetime import timedelta
        end=server.now()-timedelta(days=1)
        host=db.execute("SELECT id FROM members WHERE email='host@joinnow.local'").fetchone()[0]
        member=db.execute("SELECT id FROM members WHERE email='member@joinnow.local'").fetchone()[0]
        fixture=db.execute("""INSERT INTO activities(host_id,title,description,category,start,end,deadline,location,capacity,urgency,status)
            VALUES(?,?,?,?,?,?,?,?,?,?,'COMPLETED')""",(host,'已成行的讀書會','回饋測試','其他',(end-timedelta(hours=2)).isoformat(),
            end.isoformat(),(end-timedelta(days=2)).isoformat(),'圖書館',4,'soon')).lastrowid
        db.execute("INSERT INTO participations(activity_id,member_id,role) VALUES(?,?,'HOST')",(fixture,host))
        db.execute("INSERT INTO participations(activity_id,member_id,role) VALUES(?,?,'MEMBER')",(fixture,member))
    http = server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
    threading.Thread(target=http.serve_forever,daemon=True).start()
    if '--accessibility' in sys.argv:
        check='check-accessibility.cjs'
    elif '--mobile' in sys.argv:
        check='check-mobile-controls.cjs'
    else:
        check='check-master-flow.cjs'
    try:
        config = dict(os.environ, JOINNOW_QA_CHANNEL=channel, JOINNOW_QA_FINISHED=str(fixture),
                      JOINNOW_QA_URL=f'http://127.0.0.1:{http.server_port}',
                      JOINNOW_QA_OUT=os.environ.get('QA_OUTPUT',str(Path(tempfile.gettempdir())/f'joinnow-master-{channel}')))
        raise SystemExit(subprocess.run(['node',str(stage/check)],env=config).returncode)
    finally:
        http.shutdown()
        http.server_close()
