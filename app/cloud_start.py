"""Fail closed on ephemeral cloud SQLite; start the existing bounded HTTP server."""
import os
import sys
import json
import re
from urllib.parse import urlsplit

def configure():
    import database
    cloud=os.environ.get('RENDER')=='true'
    if cloud:
        if not database.postgres():raise ValueError('Render requires the PostgreSQL backend')
        if os.environ.get('JOINNOW_PG_ALLOW_LOCAL')=='1':raise ValueError('Local database testing is forbidden on Render')
        if os.environ.get('JOINNOW_MAIL_MODE') not in ('brevo','disabled'):raise ValueError('Render requires HTTPS mail delivery or explicitly disabled mail')
        origin=os.environ.get('JOINNOW_PUBLIC_URL') or os.environ.get('RENDER_EXTERNAL_URL','')
        parts=urlsplit(origin)
        if parts.scheme!='https' or not parts.hostname or parts.username or parts.password or parts.path not in ('','/') or parts.query or parts.fragment:raise ValueError('A public HTTPS origin is required')
        os.environ['JOINNOW_PUBLIC_URL']=origin.rstrip('/')
        os.environ['JOINNOW_SECURE_COOKIE']='1'
    return int(os.environ.get('PORT','8000'))

def failure_report(error):
    """Only fixed field names and safe machine codes; never exception text or DSN."""
    state=getattr(error,'sqlstate',None)
    try:
        import queue_crypto
        queue_crypto.key_bytes();valid_key=True
    except Exception:valid_key=False
    return {'error_type':type(error).__name__,
        'sqlstate':state if isinstance(state,str) and re.fullmatch('[A-Z0-9]{5}',state) else None,
        'missing':[key for key in ('DATABASE_URL','JOINNOW_QUEUE_KEY') if not os.environ.get(key,'').strip()],
        'queue_key_valid':valid_key}

if __name__=='__main__':
    print('JoinNow cloud boot: configuring environment',flush=True)
    try:port=configure()
    except Exception as error:
        print('Cloud configuration invalid: '+json.dumps(failure_report(error)),file=sys.stderr);raise SystemExit(1)
    print('JoinNow cloud boot: importing application',flush=True)
    import server
    from serve import BoundedHTTPServer
    server.ThreadingHTTPServer=BoundedHTTPServer
    sys.argv=[sys.argv[0],'--host','0.0.0.0','--port',str(port)]
    print('JoinNow cloud boot: initializing database and HTTP server',flush=True)
    try:server.run()
    except Exception as error:
        print('Application startup failed: '+json.dumps(failure_report(error)),file=sys.stderr);raise SystemExit(1)
