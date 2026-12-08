"""Bounded server responses and member-scoped SQL workspace pages."""
from datetime import datetime, timedelta

from matching import MatchingError, coordinates, haversine
from community import latest_announcements, latest_arrivals, unread_by_activity
from event_tools import window as checkin_window


def radius_page(db, current, category, origin, radius, include_online, sort, window):
    # Compute exact distances from a narrow projection before fetching full cards.
    # Keep NULL locations for the exclusion count, and include online independently.
    sql = "SELECT id,start,is_online,latitude,longitude FROM activities"
    args = ()
    if category:
        sql += " WHERE category=?"
        args = (category,)
    hits, unknown = [], 0
    for row in db.execute(sql, args):
        if row['is_online']:
            if include_online:
                hits.append((row['id'], row['start'], None))
            continue
        point = coordinates(row['latitude'], row['longitude'])
        if point is None:
            unknown += 1
            continue
        distance = haversine(origin, point)
        if distance <= radius:
            hits.append((row['id'], row['start'], round(distance, 2)))

    if sort == 'distance':
        hits.sort(key=lambda item: (item[2] is None, item[2] or 0, item[1], item[0]))
    else:
        hits.sort(key=lambda item: (not item[1], item[1], item[0]))

    page, size = window
    selection = hits[(page-1)*size:page*size]
    by_id = {item['id']: item for item in catalog(db, current, ids=[hit[0] for hit in selection])} if selection else {}
    result = []
    for activity_id, _, distance in selection:
        item = by_id.get(activity_id)
        if item is not None:
            item.update(distance_km=distance, distance_status='online' if distance is None else 'known', saved=False)
            result.append(item)
    return result, metadata(len(hits), *window), unknown


def catalog(db,current,category='',window=None,*,ids=None):
    query="SELECT a.*,m.name host_name,(SELECT COUNT(*) FROM waitlist_entries w WHERE w.activity_id=a.id AND w.status='OFFERED' AND w.offer_expires>?) reserved,(SELECT COUNT(*) FROM participations p WHERE p.activity_id=a.id AND p.status='ACTIVE') confirmed FROM activities a JOIN members m ON m.id=a.host_id"
    args=[current.isoformat(timespec='seconds')]
    if ids is not None:
        query += ' WHERE a.id IN (' + ','.join('?' for _ in ids) + ')'
        args.extend(ids)
    elif category:
        query+=' WHERE a.category=?'
        args.append(category)
    query+=" ORDER BY CASE WHEN a.start='' THEN 1 ELSE 0 END,a.start,a.id"
    if window:
        page,size=window
        query+=' LIMIT ? OFFSET ?'
        args.extend((size,(page-1)*size))
    rows=db.execute(query,args).fetchall()
    items=[]
    for row in rows:
        a=dict(row);a['approval_required']=1;a['status']='CANCELLED' if a['cancelled_at'] else a['status'];a['remaining']=max(0,a['capacity']-a['confirmed']-a['reserved']);a['joinable']=a['status']=='OPEN' and datetime.fromisoformat(a['deadline'])>current and a['remaining']>0;a['waitlist_available']=a['status']=='OPEN' and datetime.fromisoformat(a['deadline'])>current and a['remaining']==0;items.append(a)
    return items

def bounds(q):
    try:
        page=int(q.get('page','1'));size=int(q.get('page_size','12'))
        if not 1<=page<=100000 or not 1<=size<=50:raise ValueError()
    except (ValueError,TypeError):raise MatchingError('分頁參數無效，頁面須為正整數，每頁 1～50 筆')
    return page,size

def metadata(total,page,size):
    return {'page':page,'page_size':size,'total':total,'pages':(total+size-1)//size,'has_more':page*size<total,'next_page':page+1 if page*size<total else None}

def cut(items,q):
    page,size=bounds(q)
    return items[(page-1)*size:page*size],metadata(len(items),page,size)


def today(db,uid,current):
    tomorrow=current.replace(hour=0,minute=0,second=0,microsecond=0)+timedelta(days=1)
    row=db.execute("""SELECT a.id,a.title,a.start,a.end,a.location,a.latitude,a.longitude,a.is_online,a.status,
               p.role,EXISTS(SELECT 1 FROM attendance t WHERE t.participation_id=p.id AND t.status='PRESENT') checked_in
        FROM participations p JOIN activities a ON a.id=p.activity_id
        WHERE p.member_id=? AND p.status='ACTIVE' AND a.cancelled_at IS NULL AND a.status<>'COMPLETED'
          AND a.start<>'' AND julianday(a.start)<julianday(?) AND julianday(a.end)>julianday(?)
        ORDER BY julianday(a.start),a.id LIMIT 1""",(uid,tomorrow.isoformat(),current.isoformat())).fetchone()
    if not row:return None
    item=dict(row)
    aid=item['id']
    item['latest_announcement']=latest_announcements(db,[aid],uid).get(aid)
    item['arrival_reports']=latest_arrivals(db,[aid],uid).get(aid,[])
    item['chat_unread']=unread_by_activity(db,[aid],uid).get(aid,{}).get('unread',0)
    opens,_,available=checkin_window(item,current)
    item['checkin_opens']=opens.isoformat(timespec='seconds')
    item['checkin_available']=available
    return item

def workspace(db,uid,current,q):
    page,size=bounds(q);clock=current.isoformat()
    cte="""WITH activity AS (SELECT a.*,
      (SELECT COUNT(*) FROM participations WHERE activity_id=a.id AND status='ACTIVE') confirmed,
      (SELECT COUNT(*) FROM applications WHERE activity_id=a.id AND status='PENDING') pending_count,
      (SELECT COUNT(*) FROM waitlist_entries WHERE activity_id=a.id AND status='OFFERED' AND offer_expires>:clock) reserved,
      CASE WHEN a.cancelled_at IS NOT NULL THEN 'cancelled' WHEN a.status='COMPLETED' THEN 'completed' WHEN a.start='' THEN 'time_pending' WHEN julianday(a.end)<=julianday(:clock) THEN 'ended' WHEN julianday(a.start)<=julianday(:clock) THEN 'ongoing' ELSE 'upcoming' END phase
      FROM activities a)
    """
    sources={
      'hosted':"SELECT a.*,m.name host_name,a.capacity-a.confirmed-a.reserved remaining,(a.status='OPEN' AND julianday(a.deadline)>julianday(:clock) AND a.confirmed+a.reserved<a.capacity) joinable FROM activity a JOIN members m ON m.id=a.host_id WHERE a.host_id=:uid",
      'joined':"SELECT p.*,a.title,a.start,a.end,a.location,a.latitude,a.longitude,a.is_online,a.category,a.status activity_status,a.phase FROM participations p JOIN activity a ON a.id=p.activity_id WHERE p.member_id=:uid AND p.role<>'HOST' AND p.status='ACTIVE' AND a.phase IN ('upcoming','ongoing','time_pending')",
      'participations':"SELECT p.*,(SELECT status FROM attendance WHERE participation_id=p.id) attendance_status,a.title,a.start,a.end,a.location,a.latitude,a.longitude,a.is_online,a.category,a.status activity_status,a.phase FROM participations p JOIN activity a ON a.id=p.activity_id WHERE p.member_id=:uid",
      'applications':"SELECT j.*,a.title,a.start,a.end,a.location,a.category,a.status activity_status,a.phase,p.status participation_status,(j.status='PENDING' AND (a.status<>'OPEN' OR julianday(a.deadline)<=julianday(:clock) OR a.confirmed+a.reserved>=a.capacity)) review_blocked FROM applications j JOIN activity a ON a.id=j.activity_id LEFT JOIN participations p ON p.application_id=j.id WHERE j.member_id=:uid"}
    sources['favorites']="SELECT a.*,a.id activity_id,f.created FROM favorites f JOIN activity a ON a.id=f.activity_id WHERE f.member_id=:uid"
    sources['waitlist']="SELECT w.*,a.title,a.start,a.end,a.location,a.category,a.status activity_status,a.phase FROM waitlist_entries w JOIN activity a ON a.id=w.activity_id WHERE w.member_id=:uid"
    params={'uid':uid,'clock':clock}
    counts={key:db.execute(cte+'SELECT COUNT(*) FROM ('+sql+')',params).fetchone()[0] for key,sql in sources.items()}
    summary={'hosted':counts['hosted'],
      'upcoming':db.execute("SELECT COUNT(*) FROM participations p JOIN activities a ON a.id=p.activity_id WHERE p.member_id=? AND p.status='ACTIVE' AND a.status<>'COMPLETED' AND a.cancelled_at IS NULL AND julianday(a.start)>julianday(?)",(uid,clock)).fetchone()[0],
      'waiting':db.execute("SELECT COUNT(*) FROM applications j JOIN activities a ON a.id=j.activity_id WHERE j.member_id=? AND j.status='PENDING' AND a.cancelled_at IS NULL",(uid,)).fetchone()[0],
      'to_review':db.execute("SELECT COUNT(*) FROM applications j JOIN activities a ON a.id=j.activity_id WHERE a.host_id=? AND j.status='PENDING' AND a.cancelled_at IS NULL",(uid,)).fetchone()[0],
      'completed':db.execute("SELECT COUNT(*) FROM participations p JOIN activities a ON a.id=p.activity_id WHERE p.member_id=? AND p.status='ACTIVE' AND a.status='COMPLETED'",(uid,)).fetchone()[0]}
    preferred=next((key for key in ('joined','hosted','applications','participations') if counts[key]),'participations')
    def fetch(tab,filters=True):
        sql=sources[tab];p=dict(params);where=[]
        if filters:
            category=q.get('category','');keyword=q.get('q','').strip();status=q.get('status','')
            if len(keyword)>200:raise MatchingError('搜尋文字最多 200 字')
            if category:where.append('category=:category');p['category']=category
            if keyword:where.append('instr(lower(title||\' \'||location),lower(:keyword))>0');p['keyword']=keyword
            if status:
                allowed=('WAITING','APPROVED','OFFERED','JOINED','REJECTED','CANCELLED','EXPIRED') if tab=='waitlist' else ('PENDING','ACCEPTED','REJECTED') if tab=='applications' else ('upcoming','ongoing','ended','completed','time_pending','LEFT','REMOVED') if tab=='participations' else ('needs_review','upcoming','ongoing','ended','completed','time_pending') if tab=='hosted' else ('upcoming','ongoing','ended','completed','time_pending')
                if tab not in ('applications','waitlist'):allowed+=('cancelled',)
                if status not in allowed:raise MatchingError('活動狀態篩選無效')
                where.append('pending_count>0' if status=='needs_review' else 'status=:status' if tab in ('applications','waitlist') or status in ('LEFT','REMOVED') else "phase=:status"+(" AND status='ACTIVE'" if tab=='participations' else ''));p['status']=status
            attendance = q.get('attendance', '')
            if attendance:
                if tab != 'participations' or attendance not in ('PRESENT', 'ABSENT', 'UNMARKED'):
                    raise MatchingError('出席狀態篩選無效')
                if attendance == 'UNMARKED':
                    where.append("attendance_status IS NULL AND status='ACTIVE' AND phase IN ('ended','completed')")
                else:
                    where.append('attendance_status=:attendance')
                    p['attendance'] = attendance
        base=cte+'SELECT * FROM ('+sql+')'+(' WHERE '+' AND '.join(where) if where else '')
        total=db.execute('SELECT COUNT(*) FROM ('+base+')',p).fetchone()[0]
        order="CASE WHEN phase IN ('completed','ended') THEN 1 ELSE 0 END,start,id" if tab in ('hosted','joined') else 'id DESC'
        if tab == 'participations':
            order = 'julianday(start) DESC,id DESC'
        p.update(size=size,offset=(page-1)*size)
        rows=[dict(row) for row in db.execute(base+' ORDER BY '+order+' LIMIT :size OFFSET :offset',p)]
        for row in rows:
            if 'approval_required' in row:row['approval_required']=1
        return rows,metadata(total,page,size)
    tab=q.get('tab',preferred)
    if tab == 'auto':
        tab = preferred
    if tab not in sources:raise MatchingError('活動分類無效')
    items,paging=fetch(tab)
    if tab in ('hosted','joined','participations'):
        rooms=[item for item in items if tab!='participations' or item['status']=='ACTIVE']
        activity_key='id' if tab=='hosted' else 'activity_id'
        unread=unread_by_activity(db,[item[activity_key] for item in rooms],uid)
        for item in rooms:
            item['chat_unread']=unread.get(item[activity_key],{}).get('unread',0)
        upcoming=[item for item in rooms if item['phase'] in ('upcoming','ongoing')]
        activity_ids=[item[activity_key] for item in upcoming]
        announcements=latest_announcements(db,activity_ids,uid)
        arrivals=latest_arrivals(db,activity_ids,uid)
        for item in upcoming:
            item['latest_announcement']=announcements.get(item[activity_key])
            item['arrival_reports']=arrivals.get(item[activity_key],[])
    result={'items':items,'pagination':paging,'counts':counts,'summary':summary,'tab':tab,'suggested_tab':preferred}
    # Bounded compatibility for older clients: never return an unbounded dashboard.
    if 'tab' not in q:
        for key in sources:result[key]=fetch(key,False)[0]
    return result
