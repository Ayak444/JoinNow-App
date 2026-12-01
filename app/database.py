"""Explicit SQLite/PostgreSQL backends with a small, tested SQL compatibility surface."""
from contextlib import contextmanager
import os
from pathlib import Path
import re
import sqlite3
import threading
import atexit

WRITE_LOCK=728178143
SERIAL_TABLES={'members','activities','applications','participations','notifications','session_records','waitlist_entries','activity_series','moderation_cases','moderation_audit','activity_messages'}
UPSERT_COLUMNS={
 'auth_limits':('bucket','identity','attempts','window_started','window_seconds'),
 'password_attempts':('member_id','failures','window_started'),
 'password_reset_limits':('bucket','attempts','window_started','last_request'),
 'maintenance_state':('key','value')}

def postgres():
    value=os.environ.get('JOINNOW_DATABASE_BACKEND','sqlite').strip()
    if value not in ('sqlite','postgres'):raise ValueError('Unsupported database backend')
    return value=='postgres'

class Row(dict):
    def __getitem__(self,key):return tuple(self.values())[key] if isinstance(key,int) else super().__getitem__(key)

def row_factory(cursor):
    names=[item.name for item in (cursor.description or [])]
    return lambda values:Row(zip(names,values))

_pool=None
_pool_signature=None
_pool_lock=threading.Lock()

def close_pool():
    global _pool,_pool_signature
    with _pool_lock:
        if _pool is not None:_pool.close()
        _pool=None;_pool_signature=None

atexit.register(close_pool)

def cloud_pool(url,kwargs):
    """Bound cloud connections; transaction-local settings isolate borrowers."""
    global _pool,_pool_signature
    from psycopg_pool import ConnectionPool
    signature=(url,tuple(kwargs.items()))
    with _pool_lock:
        if _pool is None or _pool_signature!=signature:
            if _pool is not None:_pool.close()
            _pool=ConnectionPool(url,kwargs=kwargs,min_size=0,max_size=8,
                max_waiting=32,timeout=10,max_idle=60,max_lifetime=300,
                check=ConnectionPool.check_connection,name='joinnow',open=True)
            _pool_signature=signature
        return _pool

def translate(statement):
    ignore=bool(re.match(r'\s*INSERT OR IGNORE\b',statement,re.I))
    replace=re.match(r'\s*INSERT OR REPLACE INTO\s+(\w+)',statement,re.I)
    statement=re.sub(r'\bINSERT OR (IGNORE|REPLACE)\b','INSERT',statement,flags=re.I)
    if replace:
        table=replace[1].lower()
        if table not in UPSERT_COLUMNS:raise ValueError('Unsupported upsert table')
        columns=UPSERT_COLUMNS[table]
        statement+=' ON CONFLICT ('+columns[0]+') DO UPDATE SET '+','.join(f'{name}=excluded.{name}' for name in columns[1:])
    elif ignore:statement+=' ON CONFLICT DO NOTHING'
    parts=re.split(r"('(?:''|[^'])*'|\"(?:\"\"|[^\"])*\")",statement)
    for index in range(0,len(parts),2):
        text=parts[index].replace('?', '%s')
        text=re.sub(r'(?<!:):([a-zA-Z_]\w*)',r'%(\1)s',text)
        # Application SQL uses uppercase END for CASE and lowercase end/read for columns.
        text=re.sub(r'\b(end|read)\b',lambda match:'"'+match[0]+'"',text)
        parts[index]=text
    statement=''.join(parts)
    insert=re.match(r'\s*INSERT INTO\s+(\w+)',statement,re.I)
    returning=bool(insert and insert[1].lower() in SERIAL_TABLES and not re.search(r'\bRETURNING\b',statement,re.I))
    if returning:statement+=' RETURNING id'
    return statement,returning

class Cursor:
    def __init__(self,raw,returning=False):
        self.raw=raw;self.rowcount=raw.rowcount;self.lastrowid=None;self.saved=[]
        if returning:
            row=raw.fetchone()
            if row is not None:self.lastrowid=row[0];self.saved.append(row)
    def fetchone(self):return self.saved.pop(0) if self.saved else self.raw.fetchone()
    def fetchall(self):
        rows=self.saved+self.raw.fetchall();self.saved=[];return rows
    def __iter__(self):
        while True:
            row=self.fetchone()
            if row is None:break
            yield row

class PostgresConnection:
    dialect='postgres'
    def __init__(self,url=None,schema=None):
        import psycopg
        from psycopg.conninfo import conninfo_to_dict
        import certifi
        url=url or os.environ.get('DATABASE_URL','')
        if not url:raise ValueError('DATABASE_URL is required')
        info=conninfo_to_dict(url);host=info.get('host','')
        local=host in ('127.0.0.1','localhost','::1') and os.environ.get('JOINNOW_PG_ALLOW_LOCAL')=='1'
        tls={'sslmode':'disable'} if local else {'sslmode':'verify-full','sslrootcert':certifi.where()}
        self.schema=schema or os.environ.get('JOINNOW_PG_SCHEMA','public')
        if not re.fullmatch(r'[a-z][a-z0-9_]{0,62}',self.schema):raise ValueError('Invalid database schema')
        kwargs=dict(connect_timeout=10,prepare_threshold=None,autocommit=False,row_factory=row_factory,**tls)
        self.pool=cloud_pool(url,kwargs) if os.environ.get('RENDER')=='true' else None
        self.raw=self.pool.getconn() if self.pool is not None else psycopg.connect(url,**kwargs)
        self.locked=False
    def configure(self):
        # SET LOCAL keeps transaction-pooler connections isolated between requests.
        # One round trip instead of five for every transaction. The schema is
        # validated in __init__; keep every setting transaction-local for Neon.
        self.raw.execute("SET LOCAL statement_timeout=15000;"
            "SET LOCAL lock_timeout=15000;"
            "SET LOCAL idle_in_transaction_session_timeout=30000;"
            "SET LOCAL TIME ZONE 'UTC';"
            'SET LOCAL search_path TO "'+self.schema+'",public',prepare=False)
    def prepare(self):
        from psycopg.pq import TransactionStatus
        if self.raw.info.transaction_status==TransactionStatus.IDLE:self.configure()
    def lock(self):
        self.prepare()
        if not self.locked:
            self.raw.execute('SELECT pg_advisory_xact_lock(%s)',(WRITE_LOCK,));self.locked=True
    def execute(self,statement,parameters=()):
        import psycopg
        self.prepare()
        if statement.strip().upper()=='BEGIN IMMEDIATE':
            self.lock();return Cursor(self.raw.execute('SELECT 1'))
        if re.match(r'\s*(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE)\b',statement,re.I):self.lock()
        sql,returning=translate(statement)
        if isinstance(parameters,dict):parameters={k:int(v) if type(v) is bool else v for k,v in parameters.items()}
        else:parameters=tuple(int(v) if type(v) is bool else v for v in parameters)
        try:return Cursor(self.raw.execute(sql,parameters or None),returning)
        except psycopg.IntegrityError as error:raise sqlite3.IntegrityError('Database constraint violation') from error
    def executescript(self,script):
        self.lock();self.raw.execute(script,prepare=False)
    def commit(self):self.raw.commit();self.locked=False
    def rollback(self):self.raw.rollback();self.locked=False
    def close(self):
        if self.pool is not None:self.pool.putconn(self.raw)
        else:self.raw.close()
    def __enter__(self):return self
    def __exit__(self,kind,value,trace):
        if kind:self.rollback()
        else:self.commit()

@contextmanager
def connect(path=None):
    connection=PostgresConnection() if postgres() else sqlite3.connect(path,timeout=15)
    if not postgres():connection.row_factory=sqlite3.Row;connection.execute('PRAGMA foreign_keys=ON')
    try:
        with connection:yield connection
    finally:connection.close()

def initialize():
    import queue_crypto
    queue_crypto.key_bytes()
    with connect() as db:
        db.lock()
        db.raw.execute('CREATE SCHEMA IF NOT EXISTS "'+db.schema+'"')
        db.executescript((Path(__file__).parent/'schema_postgres.sql').read_text(encoding='utf-8'))
        row=db.execute("SELECT value FROM maintenance_state WHERE key='queue_key_id'").fetchone()
        if row and row['value']!=queue_crypto.key_id() and db.execute('SELECT 1 FROM mail_payloads LIMIT 1').fetchone():raise ValueError('Queue encryption key does not match pending mail')
        db.execute('INSERT OR REPLACE INTO maintenance_state VALUES(?,?)',('queue_key_id',queue_crypto.key_id()))
        db.execute('INSERT OR REPLACE INTO maintenance_state VALUES(?,?)',('schema_version','22'))

def table_names(connection):
    if getattr(connection,'dialect',None)=='postgres':return [row[0] for row in connection.execute('SELECT tablename FROM pg_tables WHERE schemaname=current_schema() ORDER BY tablename')]
    return [row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")]
