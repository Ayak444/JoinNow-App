import json
from pathlib import Path
import ssl
import urllib.request
root=Path(__file__).resolve().parent
context=ssl.create_default_context(cafile=str(root/'local-qa-root.crt'))
base='https://localhost:8443'
report={'scope':'isolated local Docker/Caddy TLS; explicit private CA trust; no public domain deployment','health':{},'public_domain_verified':False}
for endpoint in ('/healthz','/readyz'):
    with urllib.request.urlopen(base+endpoint,context=context,timeout=5) as response:report['health'][endpoint]=response.status
request=urllib.request.Request(base+'/api/login',data=json.dumps({'email':'host@joinnow.local','password':'JoinNow2026!'}).encode(),headers={'Content-Type':'application/json','X-JoinNow':'1','Origin':base},method='POST')
with urllib.request.urlopen(request,context=context,timeout=5) as response:
    cookie=response.headers.get('Set-Cookie','');report['secure_cookie']=all(text in cookie for text in ('Secure','HttpOnly','SameSite=Strict'));assert report['secure_cookie'];report['certificate_verified']=True
(root/'https-local.json').write_text(json.dumps(report,indent=2),encoding='utf-8');print(json.dumps(report))
