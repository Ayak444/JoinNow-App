"""Member-scoped activity workspace; time phases do not mutate domain status."""
from datetime import datetime


def phase(a,current):
    if a['status']=='COMPLETED': return 'completed'
    if not a['start']: return 'time_pending'
    if datetime.fromisoformat(a['end'])<=current: return 'ended'
    if datetime.fromisoformat(a['start'])<=current: return 'ongoing'
    return 'upcoming'


def workspace(db,user_id,current,activity):
    hosted=[]
    for r in db.execute('SELECT id FROM activities WHERE host_id=? ORDER BY start',(user_id,)).fetchall():
        a=activity(db,r['id']);a['phase']=phase(a,current)
        a['pending_count']=db.execute("SELECT COUNT(*) FROM applications WHERE activity_id=? AND status='PENDING'",(a['id'],)).fetchone()[0]
        hosted.append(a)
    participations=[]
    for r in db.execute('SELECT * FROM participations WHERE member_id=? ORDER BY id DESC',(user_id,)).fetchall():
        a=activity(db,r['activity_id']);p=dict(r)
        p.update(title=a['title'],start=a['start'],end=a['end'],location=a['location'],category=a['category'],activity_status=a['status'],phase=phase(a,current))
        participations.append(p)
    applications=[]
    for r in db.execute('SELECT * FROM applications WHERE member_id=? ORDER BY id DESC',(user_id,)).fetchall():
        a=activity(db,r['activity_id']);j=dict(r)
        participation=db.execute('SELECT status FROM participations WHERE application_id=?',(j['id'],)).fetchone()
        j.update(title=a['title'],start=a['start'],end=a['end'],location=a['location'],category=a['category'],activity_status=a['status'],phase=phase(a,current),
                 participation_status=participation['status'] if participation else None,
                 review_blocked=j['status']=='PENDING' and not a['joinable'])
        applications.append(j)
    joined=[p for p in participations if p['role']!='HOST' and p['status']=='ACTIVE' and p['phase'] in ('upcoming','ongoing')]
    upcoming={p['activity_id'] for p in participations if p['status']=='ACTIVE' and p['phase']=='upcoming'}
    return {'hosted':hosted,'applications':applications,'participations':participations,'joined':joined,
            'summary':{'hosted':len(hosted),'upcoming':len(upcoming),'waiting':sum(j['status']=='PENDING' for j in applications),
                       'to_review':sum(a['pending_count'] for a in hosted),'completed':sum(p['status']=='ACTIVE' and p['phase']=='completed' for p in participations)}}

def next_actions(db, member, current):
    """Surface only outstanding actions with the closest deadline first."""
    clock=current.isoformat(timespec='seconds')
    polls=db.execute("""SELECT a.id,a.title,a.deadline due,'poll' kind FROM activities a
        JOIN participations p ON p.activity_id=a.id
        WHERE p.member_id=? AND p.status='ACTIVE' AND a.status<>'COMPLETED'
        AND a.cancelled_at IS NULL AND a.start='' AND a.deadline>?
        AND EXISTS(SELECT 1 FROM poll_options o WHERE o.activity_id=a.id AND o.start>?
          AND NOT EXISTS(SELECT 1 FROM poll_votes v
            WHERE v.activity_id=o.activity_id AND v.start=o.start AND v.member_id=p.member_id))
        ORDER BY a.deadline LIMIT 4""",(member,clock,clock)).fetchall()
    attendance=db.execute("""SELECT a.id,a.title,a.start due,'rsvp' kind FROM activities a
        JOIN participations p ON p.activity_id=a.id
        WHERE p.member_id=? AND p.role<>'HOST' AND p.status='ACTIVE'
        AND a.status<>'COMPLETED' AND a.cancelled_at IS NULL AND a.start>?
        AND NOT EXISTS(SELECT 1 FROM participation_confirmations c WHERE c.participation_id=p.id)
        ORDER BY a.start LIMIT 4""",(member,clock)).fetchall()
    offers=db.execute("""SELECT a.id,a.title,w.offer_expires due,'offer' kind
        FROM waitlist_entries w JOIN activities a ON a.id=w.activity_id
        WHERE w.member_id=? AND w.status='OFFERED' AND w.offer_expires>?
        AND a.status='OPEN' AND a.cancelled_at IS NULL AND a.deadline>?
        ORDER BY w.offer_expires LIMIT 4""",(member,clock,clock)).fetchall()
    return sorted((dict(row) for row in [*polls,*attendance,*offers]),key=lambda x:(x['due'],x['id']))[:4]
