"""JoinNow local MVP. Python 3.12+, standard library only."""
import argparse
import logging
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import database
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit
from matching import PLACES, MatchingError, coordinates, locate, number, recommend
from drafting import configuration as draft_configuration, draft as parse_draft
import recovery
import email_account
import session_manager
import auth_guard
import pagination
import engagement
import event_tools
import mail_queue
import operations
import proxy_source
import notifications as inbox
from dashboard import workspace

ROOT = Path(__file__).resolve().parent
DB_PATH = Path(os.environ.get('JOINNOW_DB', str(ROOT / 'data' / 'joinnow.sqlite3')))
TZ = timezone(timedelta(hours=8))
CATEGORIES = ['運動健身', '學習共創', '戶外探索', '遊戲娛樂', '生活休閒', '其他']


class Problem(Exception):
    def __init__(self, message, status=400):
        self.message, self.status = message, status


def now():
    return datetime.now(TZ)


def stamp():
    return now().isoformat(timespec='seconds')


@contextmanager
def connect():
    with database.connect(DB_PATH) as db:yield db


def password_hash(password):
    salt = secrets.token_hex(16)
    return salt + ':' + hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1).hex()


def password_matches(password, saved):
    salt, digest = saved.split(':')
    actual = hashlib.scrypt(password.encode(), salt=salt.encode(), n=16384, r=8, p=1).hex()
    return hmac.compare_digest(actual, digest)


DUMMY_PASSWORD_HASH=password_hash(secrets.token_urlsafe(32))


def credential(data, key='password'):
    # Passwords are exact strings, including intentional leading/trailing spaces.
    value=data.get(key)
    if not isinstance(value,str) or not value.strip() or len(value)>128:
        raise Problem('請輸入有效密碼（最多 128 字元）')
    return value


def session_cookie(token, max_age=604800):
    secure='; Secure' if os.environ.get('JOINNOW_SECURE_COOKIE')=='1' else ''
    return f'session={token}; Path=/; HttpOnly; SameSite=Strict; Max-Age={max_age}{secure}'


def security_details(db,user,token):
    current=db.execute('SELECT expires FROM sessions WHERE token=?',(hashlib.sha256(token.encode()).hexdigest(),)).fetchone()
    return {'password_changed_at':user['password_changed_at'],
            'active_sessions':db.execute('SELECT COUNT(*) FROM sessions WHERE member_id=? AND expires>?',(user['id'],time.time())).fetchone()[0],
            'current_session_expires':datetime.fromtimestamp(current['expires'],TZ).isoformat(timespec='seconds')}


def initialize():
    if database.postgres():
        database.initialize()
        with connect() as db:session_manager.initialize(db)
        return
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    with connect() as db:
        db.execute('PRAGMA journal_mode=WAL')
        db.executescript((ROOT / 'schema.sql').read_text(encoding='utf-8'))
        # Additive migration for databases created by the original MVP.
        columns = {r['name'] for r in db.execute('PRAGMA table_info(activities)')}
        for name, definition in [('latitude', 'REAL'), ('longitude', 'REAL'), ('is_online', 'INTEGER NOT NULL DEFAULT 0')]:
            if name not in columns:
                db.execute(f'ALTER TABLE activities ADD COLUMN {name} {definition}')
        columns={r['name'] for r in db.execute('PRAGMA table_info(notifications)')}
        for name, definition in [('kind',"TEXT NOT NULL DEFAULT 'general'"),('scheduled_for','TEXT')]:
            if name not in columns:
                db.execute(f'ALTER TABLE notifications ADD COLUMN {name} {definition}')
        if 'bio' not in {r['name'] for r in db.execute('PRAGMA table_info(members)')}:
            db.execute("ALTER TABLE members ADD COLUMN bio TEXT NOT NULL DEFAULT ''")
        if 'password_changed_at' not in {r['name'] for r in db.execute('PRAGMA table_info(members)')}:
            db.execute('ALTER TABLE members ADD COLUMN password_changed_at TEXT')
        if 'email_verified_at' not in {r['name'] for r in db.execute('PRAGMA table_info(members)')}:
            db.execute('ALTER TABLE members ADD COLUMN email_verified_at TEXT')
        session_manager.initialize(db)
        db.execute('PRAGMA user_version=12')


def required(data, key, limit=200):
    value = data.get(key)
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise Problem(f'請填寫有效的 {key}（最多 {limit} 字）')
    return value.strip()


def date_value(value):
    try:
        dt = datetime.fromisoformat(value)
        return dt.replace(tzinfo=TZ) if dt.tzinfo is None else dt.astimezone(TZ)
    except (ValueError, TypeError):
        raise Problem('請輸入有效日期與時間')


def validate_activity(data):
    result = {key: required(data, key, 4000 if key in ('description', 'conditions') else 200)
              for key in ('title', 'description', 'category', 'location', 'start', 'end', 'deadline', 'urgency')}
    result['conditions'] = str(data.get('conditions', ''))[:2000]
    online = data.get('is_online', False)
    if not isinstance(online, bool):
        raise Problem('線上活動欄位須為布林值')
    position = coordinates(data.get('latitude'), data.get('longitude'))
    result.update(is_online=int(online), latitude=position[0] if position and not online else None,
                  longitude=position[1] if position and not online else None)
    if result['category'] not in CATEGORIES or result['urgency'] not in ('urgent', 'soon', 'long'):
        raise Problem('活動類型或時程無效')
    capacity = data.get('capacity')
    if isinstance(capacity, bool) or not isinstance(capacity, int) or not 2 <= capacity <= 500:
        raise Problem('總名額須為 2 至 500 的整數（包含發起人）')
    result['capacity'] = capacity
    start, end, deadline = (date_value(result[k]) for k in ('start', 'end', 'deadline'))
    if start >= end or deadline > start or deadline <= now():
        raise Problem('截止時間須在未來且不晚於開始時間，結束時間須晚於開始時間')
    for key, value in zip(('start', 'end', 'deadline'), (start, end, deadline)):
        result[key] = value.isoformat(timespec='seconds')
    return result


def notify(db, member_id, activity_id, text, event_key=None, kind='general', scheduled_for=None):
    db.execute('INSERT OR IGNORE INTO notifications(member_id,activity_id,text,created,event_key,kind,scheduled_for) VALUES(?,?,?,?,?,?,?)',
               (member_id, activity_id, text, stamp(), event_key,kind,scheduled_for))


def activity(db, activity_id):
    row = db.execute('SELECT a.*,m.name host_name,(SELECT COUNT(*) FROM participations p WHERE p.activity_id=a.id AND p.status=\'ACTIVE\') confirmed FROM activities a JOIN members m ON m.id=a.host_id WHERE a.id=?', (activity_id,)).fetchone()
    if row is None:
        raise Problem('找不到活動', 404)
    result = dict(row)
    result['reserved'] = engagement.reserved(db, activity_id, now())
    result['remaining'] = max(0,result['capacity'] - result['confirmed'] - result['reserved'])
    result['joinable'] = result['status'] == 'OPEN' and date_value(result['deadline']) > now() and result['remaining'] > 0
    return result


def publish_activity(db,user,fields,follow=True):
    keys=list(fields)
    cursor=db.execute(f'INSERT INTO activities(host_id,{",".join(keys)}) VALUES({",".join("?" for _ in range(len(keys)+1))})',[user['id']]+[fields[k] for k in keys])
    aid=cursor.lastrowid
    db.execute("INSERT INTO participations(activity_id,member_id,role) VALUES(?,?,'HOST')",(aid,user['id']))
    if follow:
        for follower in db.execute('SELECT member_id FROM category_follows WHERE category=? AND member_id<>?',(fields['category'],user['id'])).fetchall():
            notify(db,follower['member_id'],aid,f'你追蹤的「{fields["category"]}」有新活動：{fields["title"]}',event_key=f'follow:{aid}:{follower["member_id"]}',kind='activity')
    return activity(db,aid)


def ensure_joinable(a):
    if not a['joinable']:
        raise Problem('此活動已停止招募、超過截止時間或額滿', 409)


def ensure_host(a, user):
    if a['host_id'] != user['id']:
        raise Problem('僅活動發起人可以操作', 403)


def refresh_inbox(db):
    current = now()
    engagement.maintain(db,current,notify)
    inbox.generate_reminders(db,current,activity,notify)


def reminder_tick():
    with connect() as db:
        db.execute('BEGIN IMMEDIATE')
        refresh_inbox(db)


class Handler(BaseHTTPRequestHandler):
    server_version = 'JoinNow'

    def setup(self):
        super().setup();self.connection.settimeout(15)

    def client_ip(self):
        if os.environ.get('RENDER')=='true':return proxy_source.render_client(self.client_address[0],self.headers.get('CF-Connecting-IP'))
        return proxy_source.effective(self.client_address[0],self.headers.get('X-Real-IP'))

    def log_message(self, format, *args):
        pass

    def send_json(self, value, status=200, cookie=None, retry_after=None):
        body = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('X-Content-Type-Options', 'nosniff')
        if retry_after is not None:self.send_header('Retry-After',str(retry_after))
        if cookie:
            self.send_header('Set-Cookie', cookie)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        if self.command != 'HEAD':self.wfile.write(body)

    def do_HEAD(self):
        self.dispatch()

    def do_GET(self):
        self.dispatch()

    def do_POST(self):
        self.dispatch()

    def do_PATCH(self):
        self.dispatch()

    def dispatch(self):
        try:
            path = urlsplit(self.path).path
            if path in ('/healthz','/readyz') and self.command in ('GET','HEAD'):
                if database.postgres():
                    # Startup checks PostgreSQL before the socket starts accepting requests.
                    # Repeated platform probes must let a healthy idle compute suspend.
                    self.send_json({'ok': True})
                    return
                healthy=True
                try:
                    with connect() as health_db:health_db.execute('SELECT 1 FROM members LIMIT 1')
                    if path=='/readyz':healthy=operations.health(DB_PATH)['ok']
                except Exception:healthy=False
                self.send_json({'ok':healthy},200 if healthy else 503);return
            if os.environ.get('RENDER')=='true':
                expected=os.environ.get('JOINNOW_PUBLIC_URL','')
                if self.headers.get('Host')!=urlsplit(expected).netloc:raise Problem('網站網址不正確',421)
                origin=self.headers.get('Origin')
                if origin and origin!=expected:raise Problem('請從 JoinNow 網站送出操作',403)
            if not path.startswith('/api/'):

                if self.command not in ('GET','HEAD'):
                    raise Problem('不支援此操作', 405)
                files = {'/': ('index.html', 'text/html'), '/app.js': ('app.js', 'text/javascript'),
                         '/host_flow.js': ('host_flow.js','text/javascript'), '/publishing.js': ('publishing.js','text/javascript'), '/journey.js': ('journey.js','text/javascript'), '/journey.css': ('journey.css','text/css'), '/event_tools.js': ('event_tools.js','text/javascript'), '/event_tools.css': ('event_tools.css','text/css'), '/vendor-jsqr.js': ('vendor-jsqr.js','text/javascript'), '/engagement.js': ('engagement.js','text/javascript'), '/engagement.css': ('engagement.css','text/css'), '/interface.js': ('interface.js', 'text/javascript'), '/discovery.js': ('discovery.js', 'text/javascript'), '/drafting.js': ('drafting.js', 'text/javascript'), '/inbox.js': ('inbox.js','text/javascript'), '/inbox.css': ('inbox.css','text/css'), '/workspace.js': ('workspace.js','text/javascript'), '/workspace.css': ('workspace.css','text/css'), '/profile.js': ('profile.js','text/javascript'), '/security.js': ('security.js','text/javascript'), '/recovery.js': ('recovery.js','text/javascript'), '/email.js': ('email.js','text/javascript'), '/sessions.js': ('sessions.js','text/javascript'), '/search_time.js': ('search_time.js','text/javascript'), '/auth_guard.js': ('auth_guard.js','text/javascript'), '/auth_guard.css': ('auth_guard.css','text/css'), '/paging.css': ('paging.css','text/css'), '/search_time.css': ('search_time.css','text/css'), '/sessions.css': ('sessions.css','text/css'), '/email.css': ('email.css','text/css'), '/recovery.css': ('recovery.css','text/css'), '/profile.css': ('profile.css','text/css'), '/style.css': ('style.css', 'text/css')}
                files.update({'/favicon.svg':('favicon.svg','image/svg+xml'),'/favicon.ico':('favicon.ico','image/x-icon'),'/favicon-32.png':('favicon-32.png','image/png'),'/apple-touch-icon.png':('apple-touch-icon.png','image/png')})
                if path not in files:
                    raise Problem('找不到頁面', 404)
                file, mime = files[path]
                body = (ROOT / 'static' / file).read_bytes()
                self.send_response(200)
                self.send_header('Content-Type', mime + ('; charset=utf-8' if mime.startswith('text/') or mime=='image/svg+xml' else ''))
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Referrer-Policy','no-referrer')
                self.send_header('Cache-Control','no-store')
                self.send_header('Content-Security-Policy', "default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; style-src 'self'; script-src 'self'; object-src 'none'; frame-ancestors 'none'")
                self.end_headers()
                if self.command != 'HEAD':self.wfile.write(body)
                return
            # HEAD probes must never enter account/API transactions.
            if self.command == 'HEAD':raise Problem('不支援此操作',405)
            data = {}
            if self.command != 'GET':
                # Custom header + same-origin validation prevent cross-site form requests.
                origin = self.headers.get('Origin')
                if self.headers.get('X-JoinNow') != '1' or (origin and urlsplit(origin).netloc != self.headers.get('Host')):
                    raise Problem('請從 JoinNow 網站送出操作', 403)
                length = int(self.headers.get('Content-Length', '0'))
                if not 0 <= length <= 20000:
                    raise Problem('資料過大', 413)
                data = json.loads(self.rfile.read(length) or '{}')
                if not isinstance(data, dict):
                    raise Problem('資料格式錯誤')
            with connect() as db:
                if self.command != 'GET':
                    db.execute('BEGIN IMMEDIATE')
                cookie = SimpleCookie()
                try:
                    cookie.load(self.headers.get('Cookie', ''))
                except Exception:
                    raise Problem('登入憑證無效', 401)
                token = cookie['session'].value if 'session' in cookie else ''
                user = db.execute('SELECT m.* FROM members m JOIN sessions s ON s.member_id=m.id WHERE s.token=? AND s.expires>?', (hashlib.sha256(token.encode()).hexdigest(), time.time())).fetchone()
                if user:
                    session_manager.observe(db,token)
                    if database.postgres() and self.command == 'GET' and (
                        path in ('/api/notifications', '/api/notifications/summary', '/api/dashboard')
                        or re.fullmatch(r'/api/activities/\d+', path)
                    ):
                        operations.refresh_reminders(db, refresh_inbox)
                result = self.route(db, path, data, user, token)
                if isinstance(result,recovery.Requested) and result.job:
                    result=recovery.Requested(mail_queue.stage(db,result.job,DB_PATH),result.response,result.clear_session)
                db.commit()
                if isinstance(result,recovery.Requested):
                    if result.job and database.postgres():
                        operations.mail_wake.set()
                    try:recovery.enqueue(result.job)
                    except RuntimeError:logging.warning('Account mail delivery unavailable.')
                    self.send_json(result.response or {'ok':True,'message':recovery.MESSAGE},cookie=session_cookie('',0) if result.clear_session else None)
                elif isinstance(result,engagement.CalendarFile):
                    self.send_response(200)
                    self.send_header('Content-Type','text/calendar; charset=utf-8')
                    self.send_header('Content-Disposition','attachment; filename="'+result.filename+'"')
                    self.send_header('Cache-Control','no-store')
                    self.send_header('X-Content-Type-Options','nosniff')
                    self.send_header('Referrer-Policy','no-referrer')
                    self.send_header('Content-Length',str(len(result.body)))
                    self.end_headers();self.wfile.write(result.body)
                elif isinstance(result, tuple):
                    self.send_json(result[0], cookie=result[1])
                else:
                    self.send_json(result)
        except (BrokenPipeError,ConnectionResetError,TimeoutError):
            # A disconnected client cannot receive a second error response.
            self.close_connection=True
        except auth_guard.Blocked as error:
            self.send_json({'error':error.message,'code':'auth_rate_limited','action':error.action,'scope':error.scope,'retry_after':error.retry_after},429,retry_after=error.retry_after)
        except (Problem,engagement.EngagementError) as error:
            self.send_json({'error': error.message}, error.status)
        except (recovery.RecoveryError,session_manager.SessionError) as error:
            self.send_json({'error':error.message},error.status)
        except MatchingError as error:
            self.send_json({'error': str(error)}, 400)
        except (ValueError, TypeError, KeyError):
            self.send_json({'error': '資料格式不正確，請檢查欄位'}, 400)
        except sqlite3.IntegrityError:
            self.send_json({'error': '資料重複或不符合限制'}, 409)
        except Exception:
            self.send_json({'error': '伺服器暫時無法處理，請稍後再試'}, 500)

    def route(self, db, path, data, user, token):
        method = self.command
        if path == '/api/password-reset/config' and method == 'GET' or path == '/api/password-reset/request' and method == 'POST':
            bound=self.server.server_address
            allowed=recovery.loopback(bound[0]) and recovery.loopback(self.client_ip())
            cfg=recovery.configuration(f'http://127.0.0.1:{bound[1]}',allowed)
            if method=='GET':return {k:cfg[k] for k in ('mode','available')}|{'expires_minutes':30}
            return recovery.request(db,data,self.client_ip(),cfg,DB_PATH.parent/'reset-mail')
        if path == '/api/password-reset/validate' and method == 'POST':
            row=recovery.lookup(db,data.get('token'))
            return {'ok':True,'expires_at':datetime.fromtimestamp(row['expires'],TZ).isoformat(timespec='seconds'),'expires_in':max(0,row['expires']-time.time())}
        if path == '/api/password-reset/confirm' and method == 'POST':
            result=recovery.reset(db,data,password_hash,password_matches,stamp)
            return result,session_cookie('',0)
        if path in ('/api/email/validate','/api/email/confirm') and method=='POST':
            if path.endswith('validate'):
                row=email_account.lookup(db,data)
                return {'ok':True,'purpose':row['purpose'],'target':email_account.masked(row['target_email']),'expires_in':max(0,row['expires']-time.time())}
            bound=self.server.server_address
            cfg=recovery.configuration(f'http://127.0.0.1:{bound[1]}',recovery.loopback(bound[0]) and recovery.loopback(self.client_ip()))
            return email_account.confirm(db,data,cfg,DB_PATH.parent/'reset-mail',stamp)
        if path == '/api/me' and method == 'GET':
            return {'user': self.public_user(user) if user else None, 'categories': CATEGORIES}
        if path == '/api/draft/config' and method == 'GET':
            return draft_configuration()
        if path == '/api/draft' and method == 'POST':
            if not user:
                raise Problem('請先登入',401)
            db.commit()  # Release the write lock before any external model request.
            try:
                return parse_draft(data.get('text'))
            except ValueError as error:
                raise Problem(str(error))
        if path == '/api/places' and method == 'GET':
            return {'places': PLACES, 'note': '區域參考點為概略中心，並非已驗證的場館入口。距離為直線估算。'}
        if path in ('/api/register', '/api/login') and method == 'POST':
            action='register' if path.endswith('register') else 'login'
            auth_guard.reserve(db,self.client_ip(),action)
            email = required(data, 'email').lower()
            password = credential(data)
            if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
                raise Problem('電子郵件格式不正確')
            if action=='register':
                if len(password) < 8:
                    raise Problem('密碼至少需要 8 個字元')
                name = required(data, 'name', 40)
                if db.execute('SELECT 1 FROM members WHERE email=?',(email,)).fetchone():
                    raise Problem('暫時無法建立帳號，請嘗試登入或使用忘記密碼。',409)
                db.execute('INSERT INTO members(email,name,password) VALUES(?,?,?)', (email, name, password_hash(password)))
                auth_guard.created(db,self.client_ip())
            user = db.execute('SELECT * FROM members WHERE email=?', (email,)).fetchone()
            if action=='login':
                auth_guard.check_credentials(db,email,self.client_ip())
                valid=password_matches(password,user['password'] if user else DUMMY_PASSWORD_HASH)
                if not user or not valid:
                    auth_guard.failed(db,email,self.client_ip())
                    raise Problem('電子郵件或密碼錯誤',401)
                auth_guard.succeeded(db,email,self.client_ip())
            token = secrets.token_urlsafe(32)
            db.execute('DELETE FROM sessions WHERE expires<?', (time.time(),))
            session_manager.create(db,user['id'],token,time.time()+604800,self.headers.get('User-Agent',''),self.client_ip(),'register' if path.endswith('register') else 'login')
            return {'user': self.public_user(user)}, session_cookie(token)
        if path in ('/api/activities', '/api/recommendations') and method == 'GET':
            q = {k: v[0] for k, v in parse_qs(urlsplit(self.path).query).items()}
            items = pagination.catalog(db,now())
            for key in ('category', 'urgency'):
                if q.get(key):
                    items = [a for a in items if a[key] == q[key]]
            if q.get('q'):
                items = [a for a in items if q['q'].casefold() in ' '.join(str(a[k]) for k in ('title', 'description', 'location')).casefold()]
            if q.get('date'):
                items = [a for a in items if a['start'][:10] == q['date']]
            if q.get('min_remaining'):
                items = [a for a in items if a['remaining'] >= int(q['min_remaining'])]
            lower=date_value(q['from']) if q.get('from') else None
            upper=date_value(q['to']) if q.get('to') else None
            if lower is not None and upper is not None and lower>=upper:
                raise Problem('搜尋結束時間須晚於開始時間')
            if lower is not None:
                items = [a for a in items if date_value(a['end']) > lower]
            if upper is not None:
                items = [a for a in items if date_value(a['start']) < upper]
            if q.get('open') == '1':
                items = [a for a in items if a['joinable'] or a.get('waitlist_available')]
            origin = coordinates(q.get('latitude'), q.get('longitude'))
            radius = number(q['radius_km'], 0.1, 500, '搜尋半徑') if q.get('radius_km') else None
            sort = 'recommended' if path.endswith('recommendations') else q.get('sort', 'time')
            if sort not in ('time', 'distance', 'recommended', 'remaining'):
                raise Problem('排序方式無效')
            if (radius is not None or sort == 'distance') and origin is None:
                raise Problem('請先設定探索起點，再使用距離篩選或排序')
            if q.get('include_online', '1') not in ('0', '1'):
                raise Problem('線上活動篩選值無效')
            items, unknown = locate(items, origin, radius, q.get('include_online', '1') == '1')
            meta = {'unknown_coordinates_excluded': unknown, 'has_origin': bool(origin), 'radius_km': radius,
                    'distance_note': '直線距離估算，非導航路程；區域參考點不代表場館入口。'}
            if sort == 'recommended':
                preferences = json.loads(user['preferences']) if user else {}
                history, blocked, occupied = set(), set(), []
                if user:
                    blocked.update(r['id'] for r in db.execute('SELECT id FROM activities WHERE host_id=?', (user['id'],)))
                    blocked.update(r['activity_id'] for r in db.execute("SELECT activity_id FROM applications WHERE member_id=? AND status='PENDING'", (user['id'],)))
                    for r in db.execute("SELECT a.*,p.status participation_status FROM participations p JOIN activities a ON a.id=p.activity_id WHERE p.member_id=?", (user['id'],)):
                        if r['participation_status'] == 'ACTIVE':
                            blocked.add(r['id'])
                            if r['status'] != 'COMPLETED' and date_value(r['end']) > now():
                                occupied.append(dict(r))
                            if r['status'] == 'COMPLETED' and r['host_id'] != user['id']:
                                history.add(r['category'])
                items, conflicts = recommend(items, preferences, history, blocked, occupied, now())
                meta.update(personalized=bool(user and (preferences.get('categories') or preferences.get('from') or history)),
                            conflicts_excluded=conflicts, rule_version='rules-v1',
                            missing_signals=([ '設定興趣讓推薦更貼近你' ] if not preferences.get('categories') else []) +
                            ([ '設定空閒時段以配對活動時間' ] if not preferences.get('from') else []) +
                            ([ '設定探索起點以計算附近活動' ] if not origin else []))
                favorites={r[0] for r in db.execute('SELECT activity_id FROM favorites WHERE member_id=?',(user['id'],))} if user else set()
                for item in items:item['saved']=item['id'] in favorites
                if path.endswith('recommendations'):
                    limit = int(number(q.get('limit', 3), 1, 20, '推薦筆數'))
                    return {'recommendations': items[:limit], 'total': len(items), 'meta': meta}
            elif sort == 'distance':
                items.sort(key=lambda a: (a['distance_km'] is None, a['distance_km'] or 0, a['start'], a['id']))
            elif sort == 'remaining':
                items.sort(key=lambda a: (-a['remaining'], a['start'], a['id']))
            saved_ids={r[0] for r in db.execute('SELECT activity_id FROM favorites WHERE member_id=?',(user['id'],))} if user else set()
            for item in items:item['saved']=item['id'] in saved_ids
            page,paging=pagination.cut(items,q)
            return {'activities':page,'meta':meta,'pagination':paging}
        match = re.fullmatch(r'/api/activities/(\d+)', path)
        if match and method == 'GET':
            a = activity(db, int(match[1]))
            q = {k: v[0] for k, v in parse_qs(urlsplit(self.path).query).items()}
            a = locate([a], coordinates(q.get('latitude'), q.get('longitude')))[0][0]
            a['members'] = [dict(r) for r in db.execute("SELECT m.name,p.role FROM participations p JOIN members m ON m.id=p.member_id WHERE p.activity_id=? AND p.status='ACTIVE'", (a['id'],))]
            a['my_applications'] = [dict(r) for r in db.execute('SELECT * FROM applications WHERE activity_id=? AND member_id=?', (a['id'], user['id']))] if user else []
            a['my_participation'] = dict(p) if user and (p := db.execute("SELECT * FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'", (a['id'], user['id'])).fetchone()) else None
            if user and a['host_id'] == user['id']:
                a['applications'] = [dict(r) for r in db.execute('SELECT j.*,m.name FROM applications j JOIN members m ON m.id=j.member_id WHERE activity_id=? ORDER BY j.id DESC', (a['id'],))]
                a['participations'] = [dict(r) for r in db.execute('SELECT p.*,m.name FROM participations p JOIN members m ON m.id=p.member_id WHERE activity_id=?', (a['id'],))]
            engagement.decorate(db,a,user,now())
            event_tools.decorate(db,a,user,now())
            return a
        # Logout also clears an already expired/revoked browser credential.
        if path == '/api/logout' and method == 'POST':
            record=db.execute('SELECT member_id FROM sessions WHERE token=?',(session_manager.digest(token),)).fetchone()
            if record:session_manager.terminate(db,record['member_id'],'signed_out',token_digest=session_manager.digest(token))
            return {'ok': True}, session_cookie('',0)
        if not user:
            raise Problem('請先登入', 401)
        tool_result=event_tools.route(db,path,method,data,user,now(),activity,notify,validate_activity,publish_activity)
        if tool_result is not event_tools.UNHANDLED:return tool_result
        feature_result=engagement.route(db,path,method,data,user,now(),os.environ.get('JOINNOW_PUBLIC_URL') or f'http://127.0.0.1:{self.server.server_port}',activity,notify,CATEGORIES)
        if feature_result is not engagement.UNHANDLED:return feature_result
        if path in ('/api/email/status','/api/email/verify/request','/api/email/change/request','/api/email/change/cancel'):
            bound=self.server.server_address
            cfg=recovery.configuration(f'http://127.0.0.1:{bound[1]}',recovery.loopback(bound[0]) and recovery.loopback(self.client_ip()))
            if path.endswith('status') and method=='GET':return email_account.status(db,user,cfg)
            if path.endswith('cancel') and method=='POST':
                db.execute("DELETE FROM email_tokens WHERE member_id=? AND purpose='change'",(user['id'],))
                return {'ok':True}
            if path.endswith('request') and method=='POST':
                return email_account.issue(db,user,data,'change' if '/change/' in path else 'verify',self.client_ip(),cfg,DB_PATH.parent/'reset-mail',password_matches)
            raise Problem('不支援此操作',405)
        if path == '/api/sessions' and method=='GET':
            return session_manager.listing(db,user,token,{k:v[0] for k,v in parse_qs(urlsplit(self.path).query).items()})
        session_match=re.fullmatch(r'/api/sessions/([A-Za-z0-9_-]{22})/revoke',path)
        if method=='POST' and (session_match or path=='/api/sessions/revoke-others'):
            return session_manager.revoke(db,user,token,session_match[1] if session_match else None,data.get('current_password'),email_account.verify_password,password_matches)
        if path == '/api/security' and method == 'GET':
            return security_details(db,user,token)
        if path == '/api/security/password' and method == 'POST':
            if any(k in data for k in ('id','member_id','email')):
                raise Problem('只能修改目前登入帳號的密碼')
            current=credential(data,'current_password')
            new=credential(data,'new_password')
            if len(new)<8:
                raise Problem('新密碼須為 8～128 個字元')
            if new!=data.get('confirm_password'):
                raise Problem('兩次輸入的新密碼不一致')
            attempt=db.execute('SELECT * FROM password_attempts WHERE member_id=?',(user['id'],)).fetchone()
            in_window=attempt and time.time()-attempt['window_started']<900
            if in_window and attempt['failures']>=5:
                raise Problem('目前密碼錯誤次數過多，請於 15 分鐘後再試',429)
            if not password_matches(current,user['password']):
                failures=attempt['failures']+1 if in_window else 1
                started=attempt['window_started'] if in_window else time.time()
                db.execute('INSERT OR REPLACE INTO password_attempts VALUES(?,?,?)',(user['id'],failures,started))
                # Persist the failed-attempt counter; no account mutation has happened.
                db.commit()
                raise Problem('目前密碼錯誤，請重新輸入' if failures<5 else '目前密碼錯誤次數過多，請於 15 分鐘後再試',400 if failures<5 else 429)
            if hmac.compare_digest(current.encode(),new.encode()):
                raise Problem('新密碼須與目前密碼不同')
            changed=stamp()
            auth_guard.clear_identity(db,user['email'])
            db.execute('UPDATE members SET password=?,password_changed_at=? WHERE id=?',(password_hash(new),changed,user['id']))
            db.execute('DELETE FROM password_attempts WHERE member_id=?',(user['id'],))
            db.execute('DELETE FROM password_reset_tokens WHERE member_id=?',(user['id'],))
            db.execute('DELETE FROM email_tokens WHERE member_id=?',(user['id'],))
            session_manager.terminate(db,user['id'],'password_changed')
            replacement=secrets.token_urlsafe(32)
            session_manager.create(db,user['id'],replacement,time.time()+604800,self.headers.get('User-Agent',''),self.client_ip(),'password_change')
            updated=db.execute('SELECT * FROM members WHERE id=?',(user['id'],)).fetchone()
            return {'ok':True,'security':security_details(db,updated,replacement)},session_cookie(replacement)
        if path == '/api/profile' and method == 'PATCH':
            name = required(data, 'name', 40)
            bio=data.get('bio',user['bio'])
            if not isinstance(bio,str) or len(bio)>300:
                raise Problem('個人介紹最多 300 字')
            if 'email' in data or 'id' in data or 'member_id' in data:
                raise Problem('不能透過此介面變更帳號或其他會員資料')
            prefs = data.get('preferences', {})
            if not isinstance(prefs, dict) or not isinstance(prefs.get('categories', []), list) or any(c not in CATEGORIES for c in prefs.get('categories', [])):
                raise Problem('偏好格式錯誤')
            distance = prefs.get('max_distance', 10)
            distance = number(distance, 0.1, 500, '距離偏好')
            if prefs.get('from') or prefs.get('to'):
                if date_value(prefs.get('from')) >= date_value(prefs.get('to')):
                    raise Problem('可參與時段的結束須晚於開始')
            start=end=''
            if prefs.get('from') or prefs.get('to'):
                start=date_value(prefs.get('from')).isoformat(timespec='seconds')
                end=date_value(prefs.get('to')).isoformat(timespec='seconds')
            prefs = {'categories': list(dict.fromkeys(prefs.get('categories', []))), 'max_distance': distance, 'from': start, 'to': end}
            db.execute('UPDATE members SET name=?,preferences=?,bio=? WHERE id=?', (name, json.dumps(prefs, ensure_ascii=False),bio.strip(), user['id']))
            return {'ok': True,'user':self.public_user(db.execute('SELECT * FROM members WHERE id=?',(user['id'],)).fetchone())}
        if path == '/api/activities' and method == 'POST':
            return publish_activity(db,user,validate_activity(data))
        if match and method == 'PATCH':
            a = activity(db, int(match[1]))
            ensure_host(a, user)
            if a['status'] == 'COMPLETED':
                raise Problem('已完成的活動無法修改', 409)
            if 'status' in data:
                if data['status'] not in ('OPEN', 'CLOSED', 'COMPLETED'):
                    raise Problem('活動狀態無效')
                if data['status'] == 'OPEN' and (date_value(a['deadline']) <= now()):
                    raise Problem('額滿或逾期活動不能恢復招募', 409)
                if data['status']==a['status']:
                    return a
                db.execute('UPDATE activities SET status=? WHERE id=?', (data['status'], a['id']))
                label={'OPEN':'恢復招募','CLOSED':'關閉招募','COMPLETED':'標記為完成'}[data['status']]
                for p in db.execute("SELECT member_id FROM participations WHERE activity_id=? AND status='ACTIVE' UNION SELECT member_id FROM applications WHERE activity_id=? AND status='PENDING'", (a['id'],a['id'])).fetchall():
                    notify(db, p['member_id'], a['id'], f'「{a["title"]}」已{label}。',kind='activity')
            else:
                fields = validate_activity(data)
                if fields['capacity'] < a['confirmed'] + a['reserved']:
                    raise Problem('總名額不得少於已確認與遞補保留人數', 409)
                changed=[k for k in fields if fields[k]!=a[k]]
                if not changed:
                    return a
                db.execute(f'UPDATE activities SET {",".join(k+"=?" for k in fields)} WHERE id=?', list(fields.values()) + [a['id']])
                reason='時間已調整，請重新確認是否能參與' if any(k in changed for k in ('start','end')) else '集合方式已更新' if any(k in changed for k in ('location','is_online','latitude','longitude')) else '活動內容已更新'
                for p in db.execute("SELECT member_id FROM participations WHERE activity_id=? AND status='ACTIVE' UNION SELECT member_id FROM applications WHERE activity_id=? AND status='PENDING'", (a['id'],a['id'])).fetchall():
                    if p['member_id']!=user['id']:
                        notify(db,p['member_id'],a['id'],f'「{fields["title"]}」{reason}。',kind='activity')
            engagement.sync(db,a['id'],now(),notify)
            return activity(db, a['id'])
        match = re.fullmatch(r'/api/activities/(\d+)/apply', path)
        if match and method == 'POST':
            a = activity(db, int(match[1]))
            engagement.sync(db,a['id'],now(),notify)
            a=activity(db,a['id'])
            ensure_joinable(a)
            if db.execute("SELECT 1 FROM waitlist_entries WHERE activity_id=? AND member_id=? AND status IN ('WAITING','APPROVED','OFFERED')",(a['id'],user['id'])).fetchone():raise Problem('已有候補紀錄，請先確認或取消候補',409)
            if db.execute("SELECT 1 FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'", (a['id'], user['id'])).fetchone():
                raise Problem('你已是此活動的成員', 409)
            db.execute('INSERT INTO applications(activity_id,member_id,message,created) VALUES(?,?,?,?)', (a['id'], user['id'], str(data.get('message', ''))[:1000], stamp()))
            notify(db, a['host_id'], a['id'], f'{user["name"]} 申請加入「{a["title"]}」',kind='application')
            return {'ok': True}
        match = re.fullmatch(r'/api/applications/(\d+)/review', path)
        if match and method == 'POST':
            j = db.execute('SELECT * FROM applications WHERE id=?', (int(match[1]),)).fetchone()
            if not j:
                raise Problem('找不到申請', 404)
            a = activity(db, j['activity_id'])
            ensure_host(a, user)
            if j['status'] != 'PENDING':
                raise Problem('此申請已審核', 409)
            decision = data.get('decision')
            if decision not in ('ACCEPTED', 'REJECTED'):
                raise Problem('審核結果無效')
            if decision == 'ACCEPTED':
                engagement.sync(db,a['id'],now(),notify)
                a=activity(db,a['id'])
                ensure_joinable(a)
                db.execute('INSERT INTO participations(activity_id,member_id,application_id) VALUES(?,?,?)', (a['id'], j['member_id'], j['id']))
            db.execute('UPDATE applications SET status=? WHERE id=?', (decision, j['id']))
            notify(db, j['member_id'], a['id'], f'「{a["title"]}」的加入申請已' + ('通過' if decision == 'ACCEPTED' else '婉拒'),kind='application')
            return {'ok': True}
        match = re.fullmatch(r'/api/participations/(\d+)/leave', path)
        if match and method == 'POST':
            p = db.execute('SELECT * FROM participations WHERE id=?', (int(match[1]),)).fetchone()
            if not p:
                raise Problem('找不到參與紀錄', 404)
            a = activity(db, p['activity_id'])
            if user['id'] not in (p['member_id'], a['host_id']):
                raise Problem('沒有操作權限', 403)
            if p['role'] == 'HOST' or p['status'] != 'ACTIVE' or a['status'] == 'COMPLETED':
                raise Problem('此紀錄無法退出或移除', 409)
            status = 'LEFT' if user['id'] == p['member_id'] else 'REMOVED'
            db.execute('UPDATE participations SET status=? WHERE id=?', (status, p['id']))
            notify(db, a['host_id'] if status == 'LEFT' else p['member_id'], a['id'], f'{user["name"]} 已退出「{a["title"]}」。' if status=='LEFT' else f'你已被移出「{a["title"]}」，參與紀錄仍保留。',kind='activity')
            engagement.sync(db,a['id'],now(),notify)
            return {'ok': True}
        if path == '/api/dashboard' and method == 'GET':
            return pagination.workspace(db,user['id'],now(),{k:v[0] for k,v in parse_qs(urlsplit(self.path).query).items()})
        if path == '/api/notifications' and method == 'GET':
            q={k:v[0] for k,v in parse_qs(urlsplit(self.path).query).items()}
            return inbox.feed(db,user['id'],q,now())
        if path == '/api/notifications/summary' and method == 'GET':
            return inbox.summary(db,user['id'])
        if path == '/api/notifications/settings' and method in ('GET','PATCH'):
            if method=='GET': return inbox.settings(db,user['id'])
            try: return inbox.save_settings(db,user['id'],data)
            except ValueError as error: raise Problem(str(error))
        match=re.fullmatch(r'/api/notifications/(\d+)/read',path)
        if match and method=='POST':
            if type(data.get('read')) is not bool:
                raise Problem('請提供有效已讀狀態')
            cursor=db.execute('UPDATE notifications SET read=? WHERE id=? AND member_id=?',(int(data['read']),int(match[1]),user['id']))
            if not cursor.rowcount: raise Problem('找不到通知',404)
            return inbox.summary(db,user['id'])
        if path == '/api/notifications/read' and method == 'POST':
            through=inbox.integer(data.get('through_id',inbox.summary(db,user['id'])['latest_id']))
            db.execute('UPDATE notifications SET read=1 WHERE member_id=? AND id<=?', (user['id'],through))
            return {'ok':True,**inbox.summary(db,user['id'])}
        raise Problem('找不到 API', 404)

    @staticmethod
    def public_user(user):
        return {'id': user['id'], 'name': user['name'], 'email': user['email'], 'bio':user['bio'], 'email_verified_at':user['email_verified_at'], 'preferences': json.loads(user['preferences'])}


def enrich_demo_locations(db):
    demo = db.execute("SELECT id FROM members WHERE email='host@joinnow.local'").fetchone()
    if not demo:
        return
    areas = {'逢甲運動中心・羽球館': 'fengchia', '逢甲大學・圖書館': 'fengchia',
             '台中大坑・九號步道入口': 'dakeng', '西屯・巷口桌遊店': 'fengchia', '逢甲商圈・日光咖啡': 'fengchia'}
    for location, place_id in areas.items():
        p = next(p for p in PLACES if p['id'] == place_id)
        db.execute('UPDATE activities SET latitude=?,longitude=? WHERE host_id=? AND location=? AND latitude IS NULL AND longitude IS NULL AND is_online=0',
                   (p['latitude'], p['longitude'], demo['id'], location))
    db.execute("UPDATE activities SET is_online=1 WHERE host_id=? AND location='線上・Discord' AND latitude IS NULL", (demo['id'],))


def seed():
    with connect() as db:
        if db.execute('SELECT 1 FROM members LIMIT 1').fetchone():
            enrich_demo_locations(db)
            return
        for name, email in [('小宇', 'host@joinnow.local'), ('小安', 'member@joinnow.local')]:
            db.execute('INSERT INTO members(email,name,password) VALUES(?,?,?)', (email, name, password_hash('JoinNow2026!')))
        examples = [
            ('羽球揪團，一起揮拍吧！', '運動健身', '逢甲運動中心・羽球館', 'urgent', 1, 4, '下課後來場羽球，初學者也歡迎！球拍請自備，場地費依實際人數均分。', '有基本接球能力，請穿室內運動鞋'),
            ('把靈感變成作品：專題夥伴招募', '學習共創', '逢甲大學・圖書館', 'long', 14, 5, '想做一個真正有人使用的作品，尋找喜歡設計、前端或後端的夥伴，一起從零開始。', '每週可安排一次討論'),
            ('一起出走，大坑步道輕健行', '戶外探索', '台中大坑・九號步道入口', 'soon', 3, 6, '離開螢幕，走進山裡。慢慢走、聊聊天，結束後一起吃午餐。', '自備飲水、防曬與好走的鞋'),
            ('桌遊之夜，揪團開桌', '遊戲娛樂', '西屯・巷口桌遊店', 'soon', 5, 4, '從輕鬆的派對遊戲開始，新手有人帶，不用擔心不會玩。', '歡迎新手'),
            ('咖啡 × 英文交流', '生活休閒', '逢甲商圈・日光咖啡', 'soon', 7, 4, '用一杯咖啡的時間練習英文，不求完美，只要願意開口。', '程度不限，飲品各自負擔'),
            ('固定隊友集合！一起合作破關', '遊戲娛樂', '線上・Discord', 'long', 21, 5, '找可以長期配合的合作遊戲夥伴，每週選一天上線，輕鬆玩不壓力。', '友善溝通，有麥克風')]
        for title, category, location, urgency, days, capacity, description, conditions in examples:
            hour = 9 if category == '戶外探索' else 14 if category == '生活休閒' else 20
            start = (now() + timedelta(days=days)).replace(hour=hour, minute=0, second=0, microsecond=0)
            cursor = db.execute('INSERT INTO activities(host_id,title,description,category,start,end,deadline,location,capacity,urgency,conditions) VALUES(?,?,?,?,?,?,?,?,?,?,?)', (1, title, description, category, start.isoformat(), (start + timedelta(hours=2)).isoformat(), (start - timedelta(hours=1)).isoformat(), location, capacity, urgency, conditions))
            db.execute("INSERT INTO participations(activity_id,member_id,role) VALUES(?,1,'HOST')", (cursor.lastrowid,))
        enrich_demo_locations(db)


def run():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=8000)
    parser.add_argument('--host', default='127.0.0.1')
    parser.add_argument('--seed', action='store_true')
    parser.add_argument('--local-mail',action='store_true',help='Write reset mail to private local .eml files; loopback only')
    args = parser.parse_args()
    if args.local_mail:
        if not recovery.loopback(args.host):parser.error('--local-mail requires a loopback bind address')
        os.environ['JOINNOW_MAIL_MODE']='local'
    initialize()
    if args.seed:
        seed()
    import signal
    def terminate(signum,frame):raise KeyboardInterrupt
    signal.signal(signal.SIGTERM,terminate)
    maintenance_stop,maintenance_thread=operations.start(DB_PATH,reminder_tick)
    print(f'JoinNow running at http://{args.host}:{args.port}', flush=True)
    http=ThreadingHTTPServer((args.host,args.port),Handler)
    try:http.serve_forever()
    except KeyboardInterrupt:pass
    finally:
        maintenance_stop.set()
        operations.mail_wake.set()
        maintenance_thread.join(timeout=15)
        http.server_close()


if __name__ == '__main__':
    run()
