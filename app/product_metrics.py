"""Opt-in aggregate product telemetry and admin-only operational counts."""
from datetime import timedelta
import time

from engagement import EngagementError

UNHANDLED = object()
EVENTS = frozenset({
    'home', 'search', 'view', 'join_click', 'quick_open', 'quick_start',
    'validation_failed', 'quick_abandon', 'published', 'publish_0_30', 'publish_31_60',
    'publish_61_120', 'publish_over_120',
})


def enabled(db, uid):
    return db.execute('SELECT 1 FROM product_metrics_preferences WHERE member_id=?',(uid,)).fetchone() is not None


def count(db, uid, event, current):
    if not enabled(db,uid):
        return
    day=current.date().isoformat()
    row=db.execute('SELECT uses FROM product_metrics_budget WHERE member_id=? AND day=?',(uid,day)).fetchone()
    uses=row[0] if row else 0
    if uses>=80:
        return
    db.execute("""INSERT INTO product_metrics_budget(member_id,day,uses) VALUES(?,?,?)
        ON CONFLICT(member_id,day) DO UPDATE SET uses=excluded.uses""",(uid,day,uses+1))
    db.execute("""INSERT INTO product_metrics_daily(day,event,total) VALUES(?,?,1)
        ON CONFLICT(day,event) DO UPDATE SET total=product_metrics_daily.total+1""",(day,event))


def prune(db,current):
    db.execute('DELETE FROM product_metrics_daily WHERE day<?',((current-timedelta(days=29)).date().isoformat(),))
    db.execute('DELETE FROM product_metrics_budget WHERE day<?',(current.date().isoformat(),))


def admin_summary(db,current):
    start=(current-timedelta(days=29)).date().isoformat()
    clock=current.isoformat()
    launch=[dict(row) for row in db.execute("""SELECT SUBSTR(created_at,1,10) AS "day",COUNT(*) AS total
        FROM activities WHERE created_at>=? GROUP BY SUBSTR(created_at,1,10) ORDER BY 1""",(start,))]
    # Legacy events do not have a creation timestamp. Count outcomes using the scheduled end.
    outcomes=dict(db.execute("""SELECT COUNT(*) ended,
        COALESCE(SUM(CASE WHEN status='COMPLETED' THEN 1 ELSE 0 END),0) completed
        FROM activities WHERE end<>'' AND end>=? AND end<=?""",(start,clock)).fetchone())
    waits=dict(db.execute("""SELECT COUNT(*) total,
        COALESCE(SUM(CASE WHEN status='JOINED' THEN 1 ELSE 0 END),0) joined
        FROM waitlist_entries WHERE created>=?""",(start,)).fetchone())
    reports=dict(db.execute("""SELECT COUNT(*) total,
        AVG((julianday(reviewed_at)-julianday(created))*1440) average_minutes
        FROM moderation_cases WHERE created>=?""",(start,)).fetchone())
    active=db.execute('SELECT COUNT(DISTINCT member_id) FROM session_records WHERE last_seen>=?',
                      (time.time()-86400,)).fetchone()[0]
    series=[dict(row) for row in db.execute('SELECT day,event,total FROM product_metrics_daily WHERE day>=? ORDER BY day,event',(start,))]
    return {'launch':launch,'outcomes':outcomes,'waitlist':waits,'reports':reports,'active_24h':active,'daily':series}


def route(db,path,method,data,user,current):
    uid=user['id']
    if path=='/api/metrics/settings':
        if method=='PATCH':
            flag=data.get('enabled')
            if type(flag) is not bool:
                raise EngagementError('請選擇是否分享使用統計。')
            if flag:
                db.execute('INSERT OR IGNORE INTO product_metrics_preferences(member_id) VALUES(?)',(uid,))
            else:
                db.execute('DELETE FROM product_metrics_preferences WHERE member_id=?',(uid,))
        elif method!='GET':
            raise EngagementError('不支援此操作。',405)
        return {'enabled':enabled(db,uid)}
    if path=='/api/metrics/event' and method=='POST':
        event=data.get('event')
        if set(data)!={'event'} or not isinstance(event,str) or event not in EVENTS:
            raise EngagementError('統計事件無效。')
        count(db,uid,event,current)
        return {'ok':True}
    if path=='/api/metrics/admin' and method=='GET':
        if user['role']!='ADMIN':
            raise EngagementError('只有管理員可查看營運統計。',403)
        return admin_summary(db,current)
    return UNHANDLED
