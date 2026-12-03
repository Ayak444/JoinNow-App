"""JoinNow local MVP. Python 3.12+, standard library only."""
import argparse
import logging
from html import escape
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
from matching import DISTRICTS, PLACES, MatchingError, coordinates, locate, number, recommend
from drafting import configuration as draft_configuration, draft as parse_draft
import recovery
import email_account
import session_manager
import auth_guard
import pagination
import engagement
import event_tools
import composition
import moderation
import community
import availability
import polls
import interactions
import media
import product_metrics
import mail_queue
import operations
import proxy_source
import notifications as inbox
from dashboard import workspace, next_actions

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
        for name, definition in [('latitude', 'REAL'), ('longitude', 'REAL'), ('is_online', 'INTEGER NOT NULL DEFAULT 0'),
            ('fee_per_person','INTEGER CHECK(fee_per_person BETWEEN 0 AND 1000000)'),
            ('beginner_friendly','INTEGER NOT NULL DEFAULT 0 CHECK(beginner_friendly IN (0,1))'),
            ('equipment',"TEXT NOT NULL DEFAULT ''"), ('fee_details',"TEXT NOT NULL DEFAULT ''"),
            ('approval_required','INTEGER NOT NULL DEFAULT 1 CHECK(approval_required IN (0,1))'),
            ('offer_minutes','INTEGER NOT NULL DEFAULT 1440 CHECK(offer_minutes BETWEEN 15 AND 1440)'),
            ('cancelled_at','TEXT'),('created_at','TEXT'),('cancellation_reason','TEXT'),('rescheduled_at','TEXT'),
            ('cancel_notice_minutes','INTEGER NOT NULL DEFAULT 0 CHECK(cancel_notice_minutes BETWEEN 0 AND 10080)')]:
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
        if 'role' not in {r['name'] for r in db.execute('PRAGMA table_info(members)')}:
            db.execute("ALTER TABLE members ADD COLUMN role TEXT NOT NULL DEFAULT 'USER' CHECK(role IN ('USER','MODERATOR','ADMIN'))")
        if 'source' not in {r['name'] for r in db.execute('PRAGMA table_info(attendance)')}:
            db.execute("ALTER TABLE attendance ADD COLUMN source TEXT NOT NULL DEFAULT 'MANUAL' CHECK(source IN ('MANUAL','QR'))")
        legacy_participation={r['name'] for r in db.execute('PRAGMA table_info(participations)')}
        for name, definition in [('exited_at','TEXT'),('exit_timing',"TEXT CHECK(exit_timing IN ('EARLY','LATE'))")]:
            if name not in legacy_participation:
                db.execute(f'ALTER TABLE participations ADD COLUMN {name} {definition}')
        if 'arrival_status' not in {row['name'] for row in db.execute('PRAGMA table_info(activity_messages)')}:
            db.execute("ALTER TABLE activity_messages ADD COLUMN arrival_status TEXT CHECK(arrival_status IN ('ON_WAY','LATE','NEED_DIRECTIONS'))")
        db.execute('CREATE INDEX IF NOT EXISTS activity_messages_arrivals ON activity_messages(activity_id,member_id,id) WHERE arrival_status IS NOT NULL')
        session_manager.initialize(db)
        db.execute('PRAGMA user_version=21')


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
              for key in ('title', 'description', 'category', 'location', 'deadline', 'urgency')}
    result['conditions'] = str(data.get('conditions', ''))[:2000]
    fee = data.get('fee_per_person')
    if not composition.valid_fee(fee):
        raise Problem('每人費用須為 0 至 1,000,000 的新臺幣整數，或留空。')
    result['fee_per_person'] = fee
    friendly=data.get('beginner_friendly',False)
    if type(friendly) is not bool:
        raise Problem('請選擇有效的新手友善設定')
    result['beginner_friendly']=int(friendly)
    for key,label in (('equipment','裝備'),('fee_details','費用說明')):
        value=data.get(key,'')
        if not isinstance(value,str) or len(value)>composition.TEXT_FIELDS[key]:
            raise Problem(f'{label}最多 {composition.TEXT_FIELDS[key]} 字')
        result[key]=value.strip()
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
    approval = data.get('approval_required', True)
    minutes = data.get('offer_minutes', 1440)
    if type(approval) is not bool:
        raise Problem('請選擇有效的報名方式')
    if type(minutes) is not int or not 15 <= minutes <= 1440:
        raise Problem('候補保留時間須介於 15 至 1,440 分鐘')
    cancel_notice=data.get('cancel_notice_minutes',0)
    if type(cancel_notice) is not int or not 0<=cancel_notice<=10080:
        raise Problem('建議取消期限須介於 0 至 10,080 分鐘')
    result.update(capacity=capacity,approval_required=int(approval),offer_minutes=minutes,cancel_notice_minutes=cancel_notice)
    pending = data.get('time_pending', False)
    if type(pending) is not bool:
        raise Problem('請選擇有效的活動時間方式')
    deadline = date_value(result['deadline'])
    if pending:
        if data.get('start') not in ('', None) or data.get('end') not in ('', None):
            raise Problem('時間待協調的邀約請勿提供固定活動時間')
        if not now() < deadline <= now()+timedelta(days=30):
            raise Problem('邀約截止須在未來 30 天內')
        return result | {'start': '', 'end': '', 'deadline': deadline.isoformat(timespec='seconds')}
    start, end = (date_value(data.get(key)) for key in ('start', 'end'))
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
    if result['cancelled_at']:
        result['status']='CANCELLED'
    result['reserved'] = engagement.reserved(db, activity_id, now())
    result['remaining'] = max(0,result['capacity'] - result['confirmed'] - result['reserved'])
    result['joinable'] = result['status'] == 'OPEN' and date_value(result['deadline']) > now() and result['remaining'] > 0
    return result


def publish_activity(db,user,fields,follow=True):
    fields=dict(fields,created_at=stamp())
    keys=list(fields)
    cursor=db.execute(f'INSERT INTO activities(host_id,{",".join(keys)}) VALUES({",".join("?" for _ in range(len(keys)+1))})',[user['id']]+[fields[k] for k in keys])
    aid=cursor.lastrowid
    db.execute("INSERT INTO participations(activity_id,member_id,role) VALUES(?,?,'HOST')",(aid,user['id']))
    if follow:
        for follower in db.execute('SELECT member_id FROM category_follows WHERE category=? AND member_id<>?',(fields['category'],user['id'])).fetchall():
            if interactions.blocked(db,user['id'],follower['member_id']):continue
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
    db.execute('DELETE FROM case_attachments WHERE expires<=?', (current.isoformat(),))
    product_metrics.prune(db,current)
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

    @staticmethod
    def search_location(query, sort):
        origin = coordinates(query.get('latitude'), query.get('longitude'))
        radius = number(query['radius_km'], 0.1, 500, '搜尋半徑') if query.get('radius_km') else None
        if (radius is not None or sort == 'distance') and origin is None:
            raise Problem('請先設定探索起點，再使用距離篩選或排序')
        include_online = query.get('include_online', '1')
        if include_online not in ('0', '1'):
            raise Problem('線上活動篩選值無效')
        meta = {'has_origin': bool(origin), 'radius_km': radius,
                'distance_note': '直線距離估算，非導航路程；區域參考點不代表場館入口。'}
        return origin, radius, include_online == '1', meta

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

    def share_preview(self, body):
        number=parse_qs(urlsplit(self.path).query).get('activity',[''])[0]
        if not re.fullmatch(r'[1-9][0-9]{0,9}',number):
            return body
        with connect() as db:
            row=db.execute('SELECT id FROM activities WHERE id=?',(int(number),)).fetchone()
            if not row:
                return body
            item=activity(db,row['id'])
        if item['status']=='CANCELLED':
            status='活動已取消'
        elif item['status']=='COMPLETED':
            status='活動已完成'
        elif item['status']!='OPEN' or date_value(item['deadline'])<=now():
            status='已截止招募'
        elif not item['remaining']:
            status='活動額滿'
        else:
            status='開放報名'
        # Keep personal data and unstructured activity text out of crawler metadata.
        label='JoinNow 活動｜'+status
        meta='<meta property="og:type" content="website"><meta property="og:title" content="'+escape(label,quote=True)+'">'
        origin=os.environ.get('JOINNOW_PUBLIC_URL')
        if origin:
            meta+='<meta property="og:url" content="'+escape(origin+'/?activity='+number,quote=True)+'">'
            meta+='<meta property="og:image" content="'+escape(origin+'/apple-touch-icon.png',quote=True)+'">'
        return body.replace(b'</head>',meta.encode()+b'</head>',1)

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
            if path == '/versionz' and self.command in ('GET', 'HEAD'):
                revision = os.environ.get('RENDER_GIT_COMMIT') or os.environ.get('JOINNOW_REVISION', '')
                self.send_json({'service': 'JoinNow', 'revision': revision if re.fullmatch('[a-f0-9]{40}', revision) else None})
                return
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
                files['/place_picker.js']=('place_picker.js','text/javascript')
                files['/activity_return.js']=('activity_return.js','text/javascript')
                files['/activity_motion.js']=('activity_motion.js','text/javascript')
                files['/motion_preferences.js']=('motion_preferences.js','text/javascript')
                files['/form_time.js']=('form_time.js','text/javascript')
                files['/feedback_ux.css']=('feedback_ux.css','text/css')
                files['/theme.css']=('theme.css','text/css')
                files['/explore.css']=('explore.css','text/css')
                files['/filter_sheet.js']=('filter_sheet.js','text/javascript')
                files['/saved_searches.js']=('saved_searches.js','text/javascript')
                files['/coordination.js']=('coordination.js','text/javascript')
                files.update({'/moderation.js':('moderation.js','text/javascript'),'/community.js':('community.js','text/javascript')})
                files.update({'/quick_create.js':('quick_create.js','text/javascript'),'/quick_create.css':('quick_create.css','text/css')})
                files.update({'/favicon.svg':('favicon.svg','image/svg+xml'),'/favicon.ico':('favicon.ico','image/x-icon'),'/favicon-32.png':('favicon-32.png','image/png'),'/apple-touch-icon.png':('apple-touch-icon.png','image/png')})
                if path not in files:
                    raise Problem('找不到頁面', 404)
                file, mime = files[path]
                body = (ROOT / 'static' / file).read_bytes()
                if file=='index.html':
                    body=self.share_preview(body)
                etag = '"' + hashlib.sha256(body).hexdigest() + '"' if file!='index.html' else None
                if etag and self.headers.get('If-None-Match')==etag:
                    self.send_response(304)
                    self.send_header('ETag',etag)
                    self.send_header('Cache-Control','no-cache')
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header('Content-Type', mime + ('; charset=utf-8' if mime.startswith('text/') or mime=='image/svg+xml' else ''))
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Referrer-Policy','no-referrer')
                self.send_header('Cache-Control','no-cache' if etag else 'no-store')
                if etag:self.send_header('ETag',etag)
                self.send_header('Content-Security-Policy', "default-src 'self'; img-src 'self' blob: https://tile.openstreetmap.org; media-src 'self' blob:; style-src 'self'; style-src-attr 'unsafe-hashes' 'sha256-3oFxofzq3N//6J8H86e9ul4WT2OkJrtonB66gn/TLJw='; script-src 'self'; object-src 'none'; frame-ancestors 'none'")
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
                limit=2_800_000 if media.PATH.fullmatch(path) else 20_000
                if not 0 <= length <= limit:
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
        except (ConnectionError,TimeoutError):
            # A disconnected client cannot receive a second error response.
            self.close_connection=True
        except auth_guard.Blocked as error:
            self.send_json({'error':error.message,'code':'auth_rate_limited','action':error.action,'scope':error.scope,'retry_after':error.retry_after},429,retry_after=error.retry_after)
        except (Problem,engagement.EngagementError,composition.CompositionError) as error:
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
        image_match=media.PATH.fullmatch(path)
        if image_match:
            if method!='GET':
                if not user:raise Problem('請先登入',401)
                moderation.enforce(db,user,path,method,stamp(),data)
            return media.route(db,image_match,method,data,user,now(),activity)
        if path == '/api/me' and method == 'GET':
            return {'user': self.public_user(user) if user else None, 'categories': CATEGORIES,'metrics':bool(user and product_metrics.enabled(db,user['id']))}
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
            return {'places': PLACES, 'districts': DISTRICTS, 'note': '行政區中心與地標座標為概略參考點。距離為直線估算。'}
        if path in ('/api/register', '/api/login') and method == 'POST':
            action='register' if path.endswith('register') else 'login'
            auth_guard.reserve(db,self.client_ip(),action)
            email = required(data, 'email').lower()
            password = credential(data)
            if not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+', email):
                raise Problem('電子郵件格式不正確')
            if action=='register':
                if 'confirm_password' in data and data['confirm_password'] != password:
                    raise Problem('兩次輸入的密碼不一致')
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
            weekly = q.get('weekly_available')
            if weekly not in (None, '0', '1'):
                raise Problem('每週空檔篩選格式無效。')
            if weekly == '1' and not user:
                raise Problem('請登入後使用每週固定空檔篩選。', 401)
            radius_filters = {'category', 'page', 'page_size', 'sort', 'latitude', 'longitude',
                              'radius_km', 'include_online'}
            if (path == '/api/activities' and not user and q.get('radius_km') and
                    q.keys() <= radius_filters and q.get('sort', 'time') in ('time', 'distance')):
                sort = q.get('sort', 'time')
                origin, radius, include_online, meta = self.search_location(q, sort)
                page, paging, unknown = pagination.radius_page(
                    db, now(), q.get('category', ''), origin, radius, include_online,
                    sort, pagination.bounds(q))
                meta['unknown_coordinates_excluded'] = unknown
                return {'activities': page, 'meta': meta, 'pagination': paging}
            simple_page=(path=='/api/activities' and not user and
                         set(q)<={'category','page','page_size','sort'} and q.get('sort','time')=='time')
            window=pagination.bounds(q) if simple_page else None
            items=pagination.catalog(db,now(),q.get('category',''),window)
            if user:
                hidden_hosts=interactions.peers(db,user['id'])
                items=[a for a in items if a['host_id'] not in hidden_hosts]
            for key in ('category', 'urgency'):
                if q.get(key):
                    items = [a for a in items if a[key] == q[key]]
            if q.get('q'):
                items = [a for a in items if q['q'].casefold() in ' '.join(str(a[k]) for k in ('title', 'description', 'location')).casefold()]
            if q.get('location'):
                query = q['location'].strip().casefold()
                items = [a for a in items if query in a['location'].casefold()]
            form = q.get('format','')
            if form not in ('','online','venue'):
                raise Problem('活動形式無效')
            if form:
                items = [a for a in items if bool(a['is_online']) == (form=='online')]
            if q.get('exclude_ids'):
                ids=q['exclude_ids'].split(',')
                if len(ids)>20 or any(not re.fullmatch(r'[1-9][0-9]{0,12}', item) for item in ids):
                    raise Problem('排除的活動識別碼無效')
                excluded={int(item) for item in ids}
                items=[a for a in items if a['id'] not in excluded]
            if q.get('date'):
                if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',q['date']):
                    raise Problem('請輸入有效的活動日期')
                day = date_value(q['date'])
                tomorrow = day + timedelta(days=1)
                items = [a for a in items if a['start'] and date_value(a['start']) < tomorrow and date_value(a['end']) > day]
            if q.get('min_remaining'):
                items = [a for a in items if a['remaining'] >= int(q['min_remaining'])]
            lower=date_value(q['from']) if q.get('from') else None
            upper=date_value(q['to']) if q.get('to') else None
            if lower is not None and upper is not None and lower>=upper:
                raise Problem('搜尋結束時間須晚於開始時間')
            if lower is not None:
                items = [a for a in items if a['end'] and date_value(a['end']) > lower]
            if upper is not None:
                items = [a for a in items if a['start'] and date_value(a['start']) < upper]
            if q.get('open') == '1':
                items = [a for a in items if a['joinable'] or a.get('waitlist_available')]
            if weekly == '1':
                ranges = availability.weekly_ranges(json.loads(user['preferences']).get('weekly_availability', []))
                items = [a for a in items if availability.fits_weekly(a, ranges)]
            sort = 'recommended' if path.endswith('recommendations') else q.get('sort', 'time')
            if sort not in ('time', 'distance', 'recommended', 'remaining'):
                raise Problem('排序方式無效')
            origin, radius, include_online, meta = self.search_location(q, sort)
            items, unknown = locate(items, origin, radius, include_online)
            meta['unknown_coordinates_excluded'] = unknown
            highlights=[]
            home=path=='/api/activities' and q.get('home')=='1' and sort=='time'
            if sort=='recommended' or home:
                saved = json.loads(user['preferences']) if user else {}
                preferences = {key: saved[key] for key in ('categories', 'max_distance') if key in saved}
                if lower is not None and upper is not None:
                    preferences.update({'from': lower.isoformat(), 'to': upper.isoformat()})
                history, blocked, occupied = set(), set(), []
                if user:
                    blocked.update(r['id'] for r in db.execute('SELECT id FROM activities WHERE host_id=?', (user['id'],)))
                    blocked.update(r['activity_id'] for r in db.execute("SELECT activity_id FROM applications WHERE member_id=? AND status='PENDING'", (user['id'],)))
                    for r in db.execute("SELECT a.*,p.status participation_status FROM participations p JOIN activities a ON a.id=p.activity_id WHERE p.member_id=?", (user['id'],)):
                        if r['participation_status'] == 'ACTIVE':
                            blocked.add(r['id'])
                            if r['status'] != 'COMPLETED' and r['end'] and date_value(r['end']) > now():
                                occupied.append(dict(r))
                            if r['status'] == 'COMPLETED' and r['host_id'] != user['id']:
                                history.add(r['category'])
                ranked, conflicts = recommend(items, preferences, history, blocked, occupied, now())
                meta.update(personalized=bool(user and (preferences.get('categories') or history)),
                            conflicts_excluded=conflicts, rule_version='rules-v1',
                            missing_signals=([ '設定興趣讓推薦更貼近你' ] if not preferences.get('categories') else []) +
                            ([ '設定探索起點以計算附近活動' ] if not origin else []))
                favorites={r[0] for r in db.execute('SELECT activity_id FROM favorites WHERE member_id=?',(user['id'],))} if user else set()
                for item in ranked:item['saved']=item['id'] in favorites
                if path.endswith('recommendations'):
                    limit = int(number(q.get('limit', 3), 1, 20, '推薦筆數'))
                    return {'recommendations': ranked[:limit], 'total': len(ranked), 'meta': meta}
                if home:
                    highlights=ranked[:3]
                    excluded={item['id'] for item in highlights}
                    items=[item for item in items if item['id'] not in excluded]
                else:
                    ranked_ids = {item['id'] for item in ranked}
                    items = ranked + [item for item in items if item['id'] not in ranked_ids]
            elif sort == 'distance':
                items.sort(key=lambda a: (a['distance_km'] is None, a['distance_km'] or 0, a['start'], a['id']))
            elif sort == 'remaining':
                items.sort(key=lambda a: (-a['remaining'], a['start'], a['id']))
            saved_ids={r[0] for r in db.execute('SELECT activity_id FROM favorites WHERE member_id=?',(user['id'],))} if user else set()
            for item in items:item['saved']=item['id'] in saved_ids
            if simple_page:
                category=q.get('category')
                total=db.execute('SELECT COUNT(*) FROM activities WHERE category=?',(category,)).fetchone()[0] if category else db.execute('SELECT COUNT(*) FROM activities').fetchone()[0]
                page,paging=items,pagination.metadata(total,*window)
            else:
                page,paging=pagination.cut(items,q)
            result={'activities':page,'meta':meta,'pagination':paging}
            if home:result['recommendations']=highlights
            return result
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
                a['participations'] = [dict(r) for r in db.execute('SELECT p.*,m.name,EXISTS(SELECT 1 FROM participation_confirmations c WHERE c.participation_id=p.id) rsvp FROM participations p JOIN members m ON m.id=p.member_id WHERE activity_id=?', (a['id'],))]
            a['has_cover']=bool(db.execute('SELECT 1 FROM activity_covers WHERE activity_id=?',(a['id'],)).fetchone())
            a['has_poll']=bool(db.execute('SELECT 1 FROM poll_options WHERE activity_id=?',(a['id'],)).fetchone())
            engagement.decorate(db,a,user,now())
            event_tools.decorate(db,a,user,now())
            a['host_reliability']=moderation.reliability(db,a['host_id'])
            a['my_rsvp']=False
            if user:
                a['schedule_conflicts']=community.conflicts(db,a,user['id'])
                a['report_targets']=moderation.targets(db,a,user)
                person=a['my_participation']
                if person:
                    a['my_rsvp']=bool(db.execute('SELECT 1 FROM participation_confirmations WHERE participation_id=?',(person['id'],)).fetchone())
            return a
        # Logout also clears an already expired/revoked browser credential.
        if path == '/api/logout' and method == 'POST':
            record=db.execute('SELECT member_id FROM sessions WHERE token=?',(session_manager.digest(token),)).fetchone()
            if record:session_manager.terminate(db,record['member_id'],'signed_out',token_digest=session_manager.digest(token))
            return {'ok': True}, session_cookie('',0)
        if not user:
            raise Problem('請先登入', 401)
        if path == '/api/account/export' and method == 'GET':
            uid = user['id']
            hosted = [dict(row) for row in db.execute(
                '''SELECT id,title,description,category,start,end,deadline,location,capacity,conditions,fee_per_person,
                          beginner_friendly,equipment,fee_details,
                          is_online,status,cancelled_at
                   FROM activities WHERE host_id=? ORDER BY id''', (uid,))]
            participations = [dict(row) for row in db.execute(
                '''SELECT p.activity_id,a.title,a.start,a.end,p.role,p.status,t.status attendance_status
                   FROM participations p JOIN activities a ON a.id=p.activity_id
                   LEFT JOIN attendance t ON t.participation_id=p.id
                   WHERE p.member_id=? ORDER BY p.id''', (uid,))]
            chat_preferences = [dict(row) for row in db.execute(
                'SELECT activity_id,last_read_id,announcements_only FROM activity_chat_state WHERE member_id=? ORDER BY activity_id',
                (uid,))]
            return {'version':1, 'exported_at':stamp(),
                    'profile':{key:user[key] for key in ('name','email','bio','email_verified_at')},
                    'preferences':json.loads(user['preferences']),
                    'notification_preferences':inbox.settings(db,uid),
                    'activity_chat_preferences':chat_preferences,
                    'activities':hosted, 'participations':participations}
        moderation.enforce(db,user,path,method,stamp(),data)
        poll = polls.PATH.fullmatch(path)
        if poll:
            return polls.route(db,poll,method,data,user,now(),activity,notify,engagement.sync)
        stats=product_metrics.route(db,path,method,data,user,now())
        if stats is not product_metrics.UNHANDLED:
            return stats
        social = interactions.route(db,path,method,data,user,now(),activity)
        if social is not interactions.UNHANDLED:
            return social
        moderation_result=moderation.route(db,path,method,data,user,now(),activity,notify)
        if moderation_result is not moderation.UNHANDLED:return moderation_result
        if path=='/api/calendar' or '/chat' in path:
            query={k:v[0] for k,v in parse_qs(urlsplit(self.path).query).items()}
            community_result=community.route(db,path,method,data,user,now(),activity,notify,query)
            if community_result is not community.UNHANDLED:return community_result
        rsvp_match=re.fullmatch(r'/api/activities/(\d+)/rsvp',path)
        if rsvp_match and method=='POST':
            a=activity(db,int(rsvp_match[1]))
            if a['status'] in ('CANCELLED','COMPLETED') or not a['start'] or date_value(a['start'])<=now():
                raise Problem('出席確認只在已確定時間的活動開始前開放',409)
            person=db.execute("SELECT id FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'",(a['id'],user['id'])).fetchone()
            if not person:raise Problem('只有已加入的夥伴可確認出席',403)
            if type(data.get('confirmed')) is not bool:raise Problem('請提供有效的出席確認狀態')
            if data['confirmed']:
                change=db.execute('INSERT OR IGNORE INTO participation_confirmations VALUES(?,?)',(person['id'],stamp()))
                if change.rowcount:product_metrics.count(db,user['id'],'rsvp',now())
            else:
                db.execute('DELETE FROM participation_confirmations WHERE participation_id=?',(person['id'],))
            return {'ok':True,'confirmed':data['confirmed']}
        creation_result=composition.route(db,path,method,data,user['id'],stamp(),CATEGORIES)
        if creation_result is not composition.UNHANDLED:return creation_result
        tool_result=event_tools.route(db,path,method,data,user,now(),activity,notify,validate_activity,publish_activity)
        if tool_result is not event_tools.UNHANDLED:
            if path == '/api/activity-series' and method == 'POST':
                composition.clear_draft(db,user['id'],data.get('draft_revision'))
            return tool_result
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
        if path == '/api/saved-places' and method == 'GET':
            return {'places': json.loads(user['preferences']).get('saved_places', [])}
        remove_place = re.fullmatch(r'/api/saved-places/([a-f0-9]{16})/remove', path)
        if method == 'POST' and (path == '/api/saved-places' or remove_place):
            uid = user['id']
            # API writes already hold the same write transaction as profile edits.
            prefs = json.loads(user['preferences'])
            places = prefs.get('saved_places', [])
            if remove_place:
                places = [place for place in places if place['id'] != remove_place[1]]
            else:
                name = required(data, 'name', 80)
                point = coordinates(data.get('latitude'), data.get('longitude'))
                if point is None:
                    raise Problem('請提供緯度和經度')
                if len(places) >= 10:
                    raise Problem('最多可儲存 10 個常用地點，請先移除一個。', 409)
                places.append({'id': secrets.token_hex(8), 'name': name,
                               'latitude': round(point[0], 6), 'longitude': round(point[1], 6)})
            prefs['saved_places'] = places
            db.execute('UPDATE members SET preferences=? WHERE id=?',
                       (json.dumps(prefs, ensure_ascii=False), uid))
            return {'places': places}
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
            stored_prefs = json.loads(user['preferences'])
            weekly = availability.clean_weekly(prefs.get('weekly_availability', stored_prefs.get('weekly_availability', [])))
            prefs = {'categories': list(dict.fromkeys(prefs.get('categories', []))), 'max_distance': distance,
                     'from': start, 'to': end}
            if weekly:
                prefs['weekly_availability'] = weekly
            if 'saved_places' in stored_prefs:
                prefs['saved_places'] = stored_prefs['saved_places']
            db.execute('UPDATE members SET name=?,preferences=?,bio=? WHERE id=?', (name, json.dumps(prefs, ensure_ascii=False),bio.strip(), user['id']))
            return {'ok': True,'user':self.public_user(db.execute('SELECT * FROM members WHERE id=?',(user['id'],)).fetchone())}
        if path == '/api/activities' and method == 'POST':
            key = data.get('request_id')
            if key is not None and (not isinstance(key, str) or not re.fullmatch(r'[0-9a-f-]{36}', key)):
                raise Problem('發布識別碼格式不正確')
            fingerprint = hashlib.sha256(json.dumps(
                {k:v for k,v in data.items() if k not in ('draft_revision','request_id')
                 and not (k in ('beginner_friendly','equipment','fee_details') and v==composition.ACTIVITY_CARD_DEFAULTS[k])},
                sort_keys=True, ensure_ascii=False).encode()).hexdigest()
            if key:
                previous = db.execute('SELECT fingerprint,activity_id FROM activity_creation_requests WHERE member_id=? AND request_id=?',
                                      (user['id'], key)).fetchone()
                if previous:
                    if not hmac.compare_digest(previous['fingerprint'],fingerprint):
                        raise Problem('發布內容已變更，請重新確認',409)
                    return activity(db,previous['activity_id'])
            result = publish_activity(db,user,validate_activity(data))
            if 'poll_options' in data:
                polls.configure(db,result,data['poll_options'],now())
            if key:
                db.execute('INSERT INTO activity_creation_requests VALUES(?,?,?,?)',
                           (user['id'],key,fingerprint,result['id']))
            composition.clear_draft(db,user['id'],data.get('draft_revision'))
            return result
        if match and method == 'PATCH':
            a = activity(db, int(match[1]))
            ensure_host(a, user)
            if a['status']=='CANCELLED':
                if data.get('status')=='CANCELLED':return a
                raise Problem('已取消的活動無法修改',409)
            if a['status'] == 'COMPLETED':
                raise Problem('已完成的活動無法修改', 409)
            if 'status' in data:
                if data['status'] not in ('OPEN', 'CLOSED', 'COMPLETED','CANCELLED'):
                    raise Problem('活動狀態無效')
                if data['status'] == 'OPEN' and (date_value(a['deadline']) <= now()):
                    raise Problem('額滿或逾期活動不能恢復招募', 409)
                if data['status']=='COMPLETED' and not a['start']:
                    raise Problem('請先確認活動時間，再標記完成',409)
                if data['status']==a['status']:
                    return a
                if data['status']=='CANCELLED':
                    reason=data.get('reason','')
                    if not isinstance(reason,str) or len(reason)>500:
                        raise Problem('取消原因最多 500 字')
                    db.execute("UPDATE activities SET status='CLOSED',cancelled_at=?,cancellation_reason=? WHERE id=?",
                               (stamp(),reason.strip(),a['id']))
                    for guest in db.execute("SELECT member_id FROM participations WHERE activity_id=? AND role<>'HOST' AND status='ACTIVE' UNION SELECT member_id FROM applications WHERE activity_id=? AND status='PENDING' UNION SELECT member_id FROM waitlist_entries WHERE activity_id=? AND status IN ('WAITING','APPROVED','OFFERED')", (a['id'],a['id'],a['id'])):
                        notice=f'「{a["title"]}」已取消。'+(reason.strip() if reason.strip() else '')
                        notify(db,guest['member_id'],a['id'],notice,event_key=f'cancel:{a["id"]}:{guest["member_id"]}',kind='activity')
                    db.execute("UPDATE waitlist_entries SET status='EXPIRED',updated=?,offer_expires=NULL WHERE activity_id=? AND status IN ('WAITING','APPROVED','OFFERED')",(stamp(),a['id']))
                    db.execute('DELETE FROM checkin_tickets WHERE participation_id IN (SELECT id FROM participations WHERE activity_id=?)',(a['id'],))
                    return activity(db,a['id'])
                db.execute('UPDATE activities SET status=? WHERE id=?', (data['status'], a['id']))
                label={'OPEN':'恢復招募','CLOSED':'關閉招募','COMPLETED':'標記為完成'}[data['status']]
                for p in db.execute("SELECT member_id FROM participations WHERE activity_id=? AND status='ACTIVE' UNION SELECT member_id FROM applications WHERE activity_id=? AND status='PENDING'", (a['id'],a['id'])).fetchall():
                    notify(db, p['member_id'], a['id'], f'「{a["title"]}」已{label}。',kind='activity')
            else:
                fields = validate_activity({'approval_required':bool(a['approval_required']),'offer_minutes':a['offer_minutes'],
                                            'cancel_notice_minutes':a['cancel_notice_minutes']} | composition.activity_card_defaults(a) | data)
                if fields['start'] and not a['start'] and polls.options(db,a['id']):
                    raise Problem('已有時段投票，請從候選時段確定活動時間',409)
                if not fields['start'] and a['start']:
                    raise Problem('已定時間的活動請直接修改日期與時間',409)
                if fields['capacity'] < a['confirmed'] + a['reserved']:
                    raise Problem('總名額不得少於已確認與遞補保留人數', 409)
                changed=[k for k in fields if fields[k]!=a[k]]
                if not changed:
                    return a
                if 'start' in changed or 'end' in changed:
                    if a['start']:
                        db.execute('UPDATE activities SET rescheduled_at=? WHERE id=?',(stamp(),a['id']))
                    db.execute('DELETE FROM participation_confirmations WHERE participation_id IN (SELECT id FROM participations WHERE activity_id=?)',(a['id'],))
                db.execute(f'UPDATE activities SET {",".join(k+"=?" for k in fields)} WHERE id=?', list(fields.values()) + [a['id']])
                if any(key in changed for key in ('start','end','location','is_online','latitude','longitude')):
                    db.execute('UPDATE activity_messages SET arrival_status=NULL WHERE activity_id=? AND arrival_status IS NOT NULL',(a['id'],))
                reason='時間已調整，請重新確認是否能參與' if any(k in changed for k in ('start','end')) else '集合方式已更新' if any(k in changed for k in ('location','is_online','latitude','longitude')) else '活動內容已更新'
                if 'fee_per_person' in changed:
                    fee=fields['fee_per_person']
                    reason+='，已清除每人費用' if fee is None else '，每人費用已更新為'+('免費' if fee==0 else f'NT$ {fee:,}')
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
            if interactions.blocked(db,user['id'],a['host_id']):raise Problem('目前無法加入這場活動。',403)
            ensure_joinable(a)
            if db.execute("SELECT 1 FROM waitlist_entries WHERE activity_id=? AND member_id=? AND status IN ('WAITING','APPROVED','OFFERED')",(a['id'],user['id'])).fetchone():raise Problem('已有候補紀錄，請先確認或取消候補',409)
            if db.execute("SELECT 1 FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'", (a['id'], user['id'])).fetchone():
                raise Problem('你已是此活動的成員', 409)
            message=data.get('message','')
            if not isinstance(message,str) or len(message)>1000:
                raise Problem('報名留言最多 1,000 字')
            if db.execute("SELECT 1 FROM applications WHERE activity_id=? AND member_id=? AND status='PENDING'",(a['id'],user['id'])).fetchone():
                raise Problem('已有一筆待審申請',409)
            instant=not a['approval_required']
            application=db.execute('INSERT INTO applications(activity_id,member_id,message,created,status) VALUES(?,?,?,?,?)',
                                   (a['id'],user['id'],message.strip(),stamp(),'ACCEPTED' if instant else 'PENDING')).lastrowid
            if instant:
                db.execute('INSERT INTO participations(activity_id,member_id,application_id) VALUES(?,?,?)',
                           (a['id'],user['id'],application))
                product_metrics.count(db,user['id'],'join_success',now())
                notify(db,user['id'],a['id'],f'你已報名「{a["title"]}」。',kind='application')
                notify(db,a['host_id'],a['id'],f'{user["name"]} 已報名「{a["title"]}」。',kind='application')
            else:
                notify(db,a['host_id'],a['id'],f'{user["name"]} 申請加入「{a["title"]}」',kind='application')
            return {'ok':True,'joined':instant}
        match = re.fullmatch(r'/api/applications/(\d+)/review', path)
        if match and method == 'POST':
            j = db.execute('SELECT * FROM applications WHERE id=?', (int(match[1]),)).fetchone()
            if not j:
                raise Problem('找不到申請', 404)
            a = activity(db, j['activity_id'])
            ensure_host(a, user)
            if data.get('decision')=='ACCEPTED' and interactions.blocked(db,user['id'],j['member_id']):raise Problem('目前無法核准此申請。',403)
            if j['status'] != 'PENDING' or a['status']=='CANCELLED':
                raise Problem('此申請已審核', 409)
            decision = data.get('decision')
            if decision not in ('ACCEPTED', 'REJECTED'):
                raise Problem('審核結果無效')
            if decision == 'ACCEPTED':
                engagement.sync(db,a['id'],now(),notify)
                a=activity(db,a['id'])
                ensure_joinable(a)
                db.execute('INSERT INTO participations(activity_id,member_id,application_id) VALUES(?,?,?)', (a['id'], j['member_id'], j['id']))
                product_metrics.count(db,j['member_id'],'join_success',now())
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
            if p['role'] == 'HOST' or p['status'] != 'ACTIVE' or a['status'] in ('COMPLETED','CANCELLED'):
                raise Problem('此紀錄無法退出或移除', 409)
            status = 'LEFT' if user['id'] == p['member_id'] else 'REMOVED'
            timing=None
            if status=='LEFT':
                suggested=date_value(a['start'])-timedelta(minutes=a['cancel_notice_minutes']) if a['start'] else None
                timing='LATE' if suggested and now()>=suggested else 'EARLY'
            db.execute('UPDATE participations SET status=?,exited_at=?,exit_timing=? WHERE id=?',(status,stamp(),timing,p['id']))
            notify(db, a['host_id'] if status == 'LEFT' else p['member_id'], a['id'], f'{user["name"]} 已退出「{a["title"]}」。' if status=='LEFT' else f'你已被移出「{a["title"]}」，參與紀錄仍保留。',kind='activity')
            engagement.sync(db,a['id'],now(),notify)
            return {'ok': True}
        if path == '/api/dashboard/actions' and method == 'GET':
            return {'items':next_actions(db,user['id'],now())}
        if path == '/api/dashboard/today' and method == 'GET':
            return {'activity':pagination.today(db,user['id'],now())}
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
        preferences = json.loads(user['preferences'])
        saved_places = preferences.pop('saved_places', [])
        return {'role':user['role'], 'id': user['id'], 'name': user['name'], 'email': user['email'], 'bio':user['bio'], 'email_verified_at':user['email_verified_at'], 'preferences': preferences, 'saved_places': saved_places}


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
