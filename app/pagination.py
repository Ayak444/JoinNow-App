"""Bounded server responses and member-scoped SQL workspace pages."""
from matching import MatchingError
from datetime import datetime

def catalog(db,current):
    rows=db.execute("SELECT a.*,m.name host_name,(SELECT COUNT(*) FROM participations p WHERE p.activity_id=a.id AND p.status='ACTIVE') confirmed FROM activities a JOIN members m ON m.id=a.host_id ORDER BY a.start,a.id").fetchall()
    items=[]
    for row in rows:
        a=dict(row);a['remaining']=a['capacity']-a['confirmed'];a['joinable']=a['status']=='OPEN' and datetime.fromisoformat(a['deadline'])>current and a['remaining']>0;items.append(a)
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

def workspace(db,uid,current,q):
    page,size=bounds(q);clock=current.isoformat()
    cte="""WITH activity AS (SELECT a.*,
      (SELECT COUNT(*) FROM participations WHERE activity_id=a.id AND status='ACTIVE') confirmed,
      (SELECT COUNT(*) FROM applications WHERE activity_id=a.id AND status='PENDING') pending_count,
      CASE WHEN a.status='COMPLETED' THEN 'completed' WHEN julianday(a.end)<=julianday(:clock) THEN 'ended' WHEN julianday(a.start)<=julianday(:clock) THEN 'ongoing' ELSE 'upcoming' END phase
      FROM activities a)
    """
    sources={
      'hosted':"SELECT a.*,m.name host_name,a.capacity-a.confirmed remaining,(a.status='OPEN' AND julianday(a.deadline)>julianday(:clock) AND a.confirmed<a.capacity) joinable FROM activity a JOIN members m ON m.id=a.host_id WHERE a.host_id=:uid",
      'joined':"SELECT p.*,a.title,a.start,a.end,a.location,a.category,a.status activity_status,a.phase FROM participations p JOIN activity a ON a.id=p.activity_id WHERE p.member_id=:uid AND p.role<>'HOST' AND p.status='ACTIVE' AND a.phase IN ('upcoming','ongoing')",
      'participations':"SELECT p.*,a.title,a.start,a.end,a.location,a.category,a.status activity_status,a.phase FROM participations p JOIN activity a ON a.id=p.activity_id WHERE p.member_id=:uid",
      'applications':"SELECT j.*,a.title,a.start,a.end,a.location,a.category,a.status activity_status,a.phase,p.status participation_status,(j.status='PENDING' AND (a.status<>'OPEN' OR julianday(a.deadline)<=julianday(:clock) OR a.confirmed>=a.capacity)) review_blocked FROM applications j JOIN activity a ON a.id=j.activity_id LEFT JOIN participations p ON p.application_id=j.id WHERE j.member_id=:uid"}
    params={'uid':uid,'clock':clock}
    counts={key:db.execute(cte+'SELECT COUNT(*) FROM ('+sql+')',params).fetchone()[0] for key,sql in sources.items()}
    summary={'hosted':counts['hosted'],
      'upcoming':db.execute("SELECT COUNT(*) FROM participations p JOIN activities a ON a.id=p.activity_id WHERE p.member_id=? AND p.status='ACTIVE' AND a.status<>'COMPLETED' AND julianday(a.start)>julianday(?)",(uid,clock)).fetchone()[0],
      'waiting':db.execute("SELECT COUNT(*) FROM applications WHERE member_id=? AND status='PENDING'",(uid,)).fetchone()[0],
      'to_review':db.execute("SELECT COUNT(*) FROM applications j JOIN activities a ON a.id=j.activity_id WHERE a.host_id=? AND j.status='PENDING'",(uid,)).fetchone()[0],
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
                allowed=('PENDING','ACCEPTED','REJECTED') if tab=='applications' else ('upcoming','ongoing','ended','completed','LEFT','REMOVED') if tab=='participations' else ('upcoming','ongoing','ended','completed')
                if status not in allowed:raise MatchingError('活動狀態篩選無效')
                where.append('status=:status' if tab=='applications' or status in ('LEFT','REMOVED') else "phase=:status"+(" AND status='ACTIVE'" if tab=='participations' else ''));p['status']=status
        base=cte+'SELECT * FROM ('+sql+')'+(' WHERE '+' AND '.join(where) if where else '')
        total=db.execute('SELECT COUNT(*) FROM ('+base+')',p).fetchone()[0]
        order="CASE WHEN phase IN ('completed','ended') THEN 1 ELSE 0 END,start,id" if tab in ('hosted','joined') else 'id DESC'
        p.update(size=size,offset=(page-1)*size)
        rows=[dict(row) for row in db.execute(base+' ORDER BY '+order+' LIMIT :size OFFSET :offset',p)]
        return rows,metadata(total,page,size)
    tab=q.get('tab',preferred)
    if tab not in sources:raise MatchingError('活動分類無效')
    items,paging=fetch(tab)
    result={'items':items,'pagination':paging,'counts':counts,'summary':summary,'tab':tab,'suggested_tab':preferred}
    # Bounded compatibility for older clients: never return an unbounded dashboard.
    if 'tab' not in q:
        for key in sources:result[key]=fetch(key,False)[0]
    return result
