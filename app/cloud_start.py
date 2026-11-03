"""Fail closed on ephemeral cloud SQLite; start the existing bounded HTTP server."""
import os
import sys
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

if __name__=='__main__':
    try:port=configure()
    except Exception:
        print('Cloud configuration invalid; check PostgreSQL, queue key, HTTPS origin and mail transport.',file=sys.stderr);raise SystemExit(1)
    import server
    from serve import BoundedHTTPServer
    server.ThreadingHTTPServer=BoundedHTTPServer
    sys.argv=[sys.argv[0],'--host','0.0.0.0','--port',str(port)]
    try:server.run()
    except Exception:
        print('Application startup failed; check database connectivity and configuration. Secret values omitted.',file=sys.stderr);raise SystemExit(1)
