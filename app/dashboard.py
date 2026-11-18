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
