"""Evidence-scoped reports, staff decisions, appeals and server-enforced restrictions."""
import json
import re
from datetime import timedelta

from engagement import EngagementError


UNHANDLED = object()
KINDS = {
    'false_event':'虛假活動','no_show':'無故缺席或主辦人未到','bad_cancellation':'惡意取消',
    'misinformation':'蓄意填寫不實資料','spam':'洗版或垃圾活動','harassment':'騷擾或威脅',
    'scam':'疑似詐騙','abusive_reporting':'惡意檢舉','ban_evasion':'規避停權','other':'其他問題',
}
POLICY = {'creation_days':3,'registration_days':3,'suspension_days':7,'observation_days':180}


def text(data, key, limit, required=True):
    value = data.get(key, '')
    if not isinstance(value, str) or len(value) > limit or required and not value.strip():
        raise EngagementError(f'請確認輸入內容（最多 {limit} 字）。')
    return value.strip()


def staff(user):
    if user['role'] not in ('MODERATOR','ADMIN'):
        raise EngagementError('僅審查人員可執行此操作。',403)


def current_policy(db):
    row = db.execute('SELECT payload FROM moderation_policy WHERE id=1').fetchone()
    return json.loads(row['payload']) if row else POLICY


def audit(db, actor, case, action, current, details=None):
    db.execute('INSERT INTO moderation_audit(actor_id,case_id,action,created,details) VALUES(?,?,?,?,?)',
               (actor,case,action,current,json.dumps(details or {},ensure_ascii=False)))


def enforce(db, user, path, method, current, data):
    if method not in ('POST','PATCH') or not path.startswith(('/api/activities','/api/activity-series','/api/applications','/api/participations','/api/waitlist')):
        return
    create = path in ('/api/activities','/api/activity-series') or path.endswith('/copy')
    register = path.endswith(('/apply','/waitlist','/accept'))
    if not create and not register and path.endswith(('/leave','/cancel')):
        return
    if method=='PATCH' and re.fullmatch(r'/api/activities/\d+',path) and data.get('status')=='CANCELLED':
        return
    rows = db.execute("""SELECT level FROM moderation_cases WHERE subject_id=?
        AND state IN ('ACTIONED','APPEAL_PENDING','UPHELD') AND level>=2
        AND (level=5 OR restriction_until>?)""",(user['id'],current))
    if any(row['level']>=4 or (create and row['level']==2) or (register and row['level']==3) for row in rows):
        raise EngagementError('帳號目前受到活動操作限制。請到「檢舉與申訴」查看原因。',403)


def eligible(db, a, participant):
    return participant == a['host_id'] or db.execute(
        "SELECT 1 FROM participations WHERE activity_id=? AND member_id=? AND status='ACTIVE'",
        (a['id'],participant)).fetchone() is not None


def targets(db, a, user):
    people = [{'id':a['host_id'],'name':a['host_name']}]
    if eligible(db,a,user['id']):
        people += [dict(r) for r in db.execute("""SELECT m.id,m.name FROM participations p JOIN members m ON m.id=p.member_id
            WHERE p.activity_id=? AND p.role<>'HOST' AND p.status='ACTIVE' ORDER BY p.id""",(a['id'],))]
    return [person for person in people if person['id']!=user['id']]


def reliability(db, member):
    present=db.execute("""SELECT COUNT(DISTINCT a.id) FROM attendance t
        JOIN participations p ON p.id=t.participation_id JOIN activities a ON a.id=p.activity_id
        WHERE p.member_id=? AND p.role<>'HOST' AND t.status='PRESENT' AND t.source='QR'
        AND a.status='COMPLETED' AND a.cancelled_at IS NULL""",(member,)).fetchone()[0]
    absent=db.execute("""SELECT COUNT(DISTINCT activity_id) FROM moderation_cases WHERE subject_id=?
        AND kind='no_show' AND state IN ('ACTIONED','UPHELD')""",(member,)).fetchone()[0]
    hosted=db.execute("SELECT COUNT(*) FROM activities WHERE host_id=? AND status='COMPLETED'",(member,)).fetchone()[0]
    return {'verified_present':present,'confirmed_absences':absent,'completed_hosting':hosted,
            'sufficient_history':present+absent>=3}


def submit_report(db, a, user, data, current):
    reporter=user['id']
    subject=data.get('subject_id',a['host_id'])
    kind=data.get('kind')
    if type(subject) is not int or subject==reporter or kind not in KINDS:
        raise EngagementError('請選擇有效的對象與檢舉原因。')
    if subject!=a['host_id'] and (not eligible(db,a,reporter) or not eligible(db,a,subject)):
        raise EngagementError('僅活動成員可檢舉同場參與者。',403)
    if kind=='no_show' and (not eligible(db,a,reporter) or not a['end'] or a['end']>current.isoformat() or a['cancelled_at']):
        raise EngagementError('活動結束後，仍在參與名單中的會員可回報缺席。',409)
    recent=(current-timedelta(days=1)).isoformat(timespec='seconds')
    if db.execute('SELECT COUNT(*) FROM moderation_cases WHERE reporter_id=? AND created>?',(reporter,recent)).fetchone()[0]>=5:
        raise EngagementError('今天的檢舉已達上限，請稍後再試。',429)
    if db.execute("""SELECT 1 FROM moderation_cases WHERE reporter_id=? AND subject_id=? AND activity_id=?
        AND kind=? AND state IN ('OPEN','ACTIONED','APPEAL_PENDING','UPHELD')""",(reporter,subject,a['id'],kind)).fetchone():
        raise EngagementError('已收到相同檢舉，請到案件清單查看進度。',409)
    description=text(data,'description',1500)
    evidence=text(data,'evidence',3000,False)
    message_id=data.get('message_id')
    if message_id is not None:
        if type(message_id) is not int or not eligible(db,a,reporter):
            raise EngagementError('僅活動成員可檢舉原始留言。',403)
        message=db.execute('SELECT body,member_id FROM activity_messages WHERE id=? AND activity_id=?',
                           (message_id,a['id'])).fetchone()
        if not message or message['member_id']!=subject:
            raise EngagementError('找不到對應的活動留言。',404)
        evidence=f'原始留言 #{message_id} · {message["body"]}\n{evidence}'
    result=db.execute("""INSERT INTO moderation_cases(reporter_id,subject_id,activity_id,kind,description,evidence,created)
        VALUES(?,?,?,?,?,?,?)""",(reporter,subject,a['id'],kind,description,evidence,current.isoformat(timespec='seconds')))
    return {'ok':True,'id':result.lastrowid}


def decide(db, case, user, action, data, current, notify):
    staff(user)
    uid=user['id']
    if uid in (case['subject_id'],case['reporter_id']):
        raise EngagementError('請由未涉及此案件的審查人員處理。',403)
    stamp=current.isoformat(timespec='seconds')
    case_id=case['id']
    reason=text(data,'reason',800)
    decision=data.get('decision')
    if action=='appeal-review':
        if case['state']!='APPEAL_PENDING' or decision not in ('UPHELD','REVOKED'):
            raise EngagementError('這筆申訴已處理或決定無效。',409)
        db.execute('UPDATE moderation_cases SET state=?,appeal_result=? WHERE id=?',(decision,reason,case_id))
        audit(db,uid,case_id,'appeal:'+decision,stamp)
        notify(db,case['subject_id'],case['activity_id'],
               f'案件 #{case_id} 的申訴已完成審查，請到「檢舉與申訴」查看結果。',
               f'moderation:appeal:{case_id}',kind='activity')
        return {'ok':True}
    if case['state']!='OPEN' or decision not in ('DISMISSED','ACTIONED'):
        raise EngagementError('這筆案件已處理或決定無效。',409)
    level=None
    restriction=None
    verified=''
    if decision=='ACTIONED':
        level=data.get('level')
        if type(level) is not int or not 0<=level<=5:
            raise EngagementError('處分等級須為 0 至 5。')
        verified=text(data,'verified_evidence',3000)
        if case['kind']=='no_show' and db.execute("""SELECT 1 FROM attendance t
            JOIN participations p ON p.id=t.participation_id WHERE p.activity_id=? AND p.member_id=?
            AND t.status='PRESENT' AND t.source='QR'""",(case['activity_id'],case['subject_id'])).fetchone():
            raise EngagementError('當事人已有核驗報到紀錄，請先核對證據。',409)
        target=db.execute('SELECT role FROM members WHERE id=?',(case['subject_id'],)).fetchone()
        if target['role']!='USER' and user['role']!='ADMIN':
            raise EngagementError('審查人員的案件需由管理員處理。',403)
        policy=current_policy(db)
        if level==5:
            if user['role']!='ADMIN':
                raise EngagementError('只有管理員可審查永久封鎖。',403)
            since=(current-timedelta(days=policy['observation_days'])).isoformat(timespec='seconds')
            if not db.execute("""SELECT 1 FROM moderation_cases WHERE subject_id=? AND id<>? AND reviewed_at>=?
                AND state IN ('ACTIONED','UPHELD') AND level>=4""",(case['subject_id'],case_id,since)).fetchone():
                raise EngagementError('永久封鎖須有觀察期間內另一件已確認的重大違規。',409)
        if level in (2,3,4):
            days=policy[{2:'creation_days',3:'registration_days',4:'suspension_days'}[level]]
            restriction=(current+timedelta(days=days)).isoformat(timespec='seconds')
    db.execute("""UPDATE moderation_cases SET state=?,level=?,restriction_until=?,decision_reason=?,verified_evidence=?,
        reviewer_id=?,reviewed_at=? WHERE id=?""",(decision,level,restriction,reason,verified,uid,stamp,case_id))
    audit(db,uid,case_id,'review:'+decision,stamp,{'level':level,'restriction_until':restriction})
    notify(db,case['reporter_id'],case['activity_id'],f'你提交的案件 #{case_id} 已完成審查。',
           f'moderation:reporter:{case_id}',kind='activity')
    if decision=='ACTIONED':
        notify(db,case['subject_id'],case['activity_id'],f'案件 #{case_id} 已完成審查，請到「檢舉與申訴」查看詳情。',
               f'moderation:subject:{case_id}',kind='activity')
    return {'ok':True}


def route(db,path,method,data,user,current,activity,notify):
    uid=user['id']
    stamp=current.isoformat(timespec='seconds')
    if path=='/api/moderation/mine' and method=='GET':
        reports=[dict(row) for row in db.execute("""SELECT id,activity_id,kind,state,created FROM moderation_cases
            WHERE reporter_id=? ORDER BY id DESC LIMIT 50""",(uid,))]
        decisions=[dict(row) for row in db.execute("""SELECT id,activity_id,kind,state,level,restriction_until,decision_reason,appeal_result
            FROM moderation_cases WHERE subject_id=? AND state IN ('ACTIONED','APPEAL_PENDING','UPHELD','REVOKED') ORDER BY id DESC LIMIT 50""",(uid,))]
        return {'reports':reports,'decisions':decisions,'kinds':KINDS}
    if path=='/api/moderation/staff' and method=='GET':
        staff(user)
        rows=db.execute("""SELECT c.*,a.title activity_title,EXISTS(SELECT 1 FROM case_attachments ca WHERE ca.case_id=c.id AND ca.expires>?) has_attachment FROM moderation_cases c JOIN activities a ON a.id=c.activity_id
            WHERE c.reporter_id<>? AND c.subject_id<>? ORDER BY CASE WHEN c.state IN ('OPEN','APPEAL_PENDING') THEN 0 ELSE 1 END,c.id DESC LIMIT 50""",(stamp,uid,uid))
        return {'cases':[dict(row) for row in rows],
                'audit':[dict(row) for row in db.execute('SELECT * FROM moderation_audit ORDER BY id DESC LIMIT 50')],
                'policy':current_policy(db),'kinds':KINDS}
    if path=='/api/moderation/policy' and method=='PATCH':
        if user['role']!='ADMIN':
            raise EngagementError('僅管理員可調整處分政策。',403)
        if data.keys()!=POLICY.keys() or any(type(value) is not int or not 1<=value<=365 for value in data.values()):
            raise EngagementError('各項政策天數須介於 1 至 365。')
        db.execute("""INSERT INTO moderation_policy(id,payload) VALUES(1,?)
            ON CONFLICT(id) DO UPDATE SET payload=excluded.payload""",(json.dumps(data),))
        audit(db,uid,None,'policy',stamp,data)
        return data
    report=re.fullmatch(r'/api/activities/(\d+)/report',path)
    if report and method=='POST':
        return submit_report(db,activity(db,int(report[1])),user,data,current)
    match=re.fullmatch(r'/api/moderation/cases/(\d+)/(appeal|review|appeal-review)',path)
    if not match or method!='POST':
        return UNHANDLED
    case_id,action=int(match[1]),match[2]
    if action!='appeal':
        staff(user)
    case=db.execute('SELECT * FROM moderation_cases WHERE id=?',(case_id,)).fetchone()
    if not case or action=='appeal' and case['subject_id']!=uid:
        raise EngagementError('找不到案件。',404)
    if action=='appeal':
        if case['state']!='ACTIONED':
            raise EngagementError('這筆案件目前無法提出申訴。',409)
        db.execute("UPDATE moderation_cases SET state='APPEAL_PENDING',appeal_note=? WHERE id=?",
                   (text(data,'note',3000),case_id))
        audit(db,uid,case_id,'appeal:submitted',stamp)
        return {'ok':True}
    return decide(db,case,user,action,data,current,notify)
