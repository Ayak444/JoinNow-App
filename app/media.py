"""Bounded image storage in the existing durable database, with distinct evidence access."""
import base64
import binascii
import io
import os
import re
from datetime import timedelta

from PIL import Image, ImageOps
from engagement import EngagementError
from moderation import audit, staff

PATH = re.compile(r'/api/(activities/(\d+)/cover|moderation/cases/(\d+)/attachment)(/remove)?')
MAX_INPUT = 2 * 1024 * 1024
MAX_STORED = 160_000
FORMATS = {'image/jpeg':'JPEG', 'image/png':'PNG', 'image/webp':'WEBP'}


def normalized(data):
    mime, value = data.get('type'), data.get('content')
    if not isinstance(mime,str) or mime not in FORMATS or not isinstance(value,str) or len(value)>4*((MAX_INPUT+2)//3):
        raise EngagementError('請選擇 2 MB 以內的 JPEG、PNG 或 WebP 圖片。')
    try:
        raw = base64.b64decode(value,validate=True)
        if len(raw)>MAX_INPUT:
            raise ValueError
        with Image.open(io.BytesIO(raw), formats=[FORMATS[mime]]) as source:
            if source.width*source.height>12_000_000 or getattr(source,'n_frames',1)!=1:
                raise ValueError
            source.load()
            img = ImageOps.exif_transpose(source).convert('RGB')
            img.thumbnail((1440,1440))
            output=io.BytesIO()
            img.save(output,'JPEG',quality=78,optimize=True,exif=b'')
            if output.tell()>MAX_STORED:
                img.thumbnail((900,900))
                output=io.BytesIO()
                img.save(output,'JPEG',quality=66,optimize=True,exif=b'')
            if output.tell()>MAX_STORED:
                raise ValueError
            return base64.b64encode(output.getvalue()).decode('ascii')
    except (ValueError, OSError, SyntaxError, binascii.Error, Image.DecompressionBombError):
        raise EngagementError('無法讀取這張圖片。請選擇單張、1200 萬畫素以內的 JPEG、PNG 或 WebP。')


def route(db,match,method,data,user,current,activity):
    aid, cid = match[2], match[3]
    table, key, stamp = ('activity_covers','activity_id','updated') if aid else ('case_attachments','case_id','expires')
    oid=int(aid or cid)
    now=current.isoformat(timespec='seconds')
    if aid:
        a=activity(db,oid)
        if method!='GET' and (not user or user['id']!=a['host_id']):
            raise EngagementError('只有主辦人可更換封面。',403)
    else:
        if not user:
            raise EngagementError('請先登入。',401)
        case=db.execute('SELECT * FROM moderation_cases WHERE id=?',(oid,)).fetchone()
        if method=='GET':
            staff(user)
            if not case or user['id'] in (case['reporter_id'],case['subject_id']):
                raise EngagementError('無法查看這筆附件。',404)
        elif not case or case['reporter_id']!=user['id'] or case['state']!='OPEN':
            raise EngagementError('無法修改這筆附件。',404)
    if method=='GET' and not match[4]:
        row=db.execute(f'SELECT content,{stamp} FROM {table} WHERE {key}=?',(oid,)).fetchone()
        if not row or (cid and row['expires']<=now):
            raise EngagementError('找不到圖片或附件已到期。',404)
        if cid:
            audit(db,user['id'],oid,'attachment:viewed',now)
        return {'content':row['content'],'type':'image/jpeg'}
    if method!='POST':
        raise EngagementError('不支援這個操作。',405)
    if match[4]:
        db.execute(f'DELETE FROM {table} WHERE {key}=?',(oid,))
        return {'ok':True}
    if os.environ.get('JOINNOW_DISABLE_UPLOADS')=='1':
        raise EngagementError('圖片上傳暫停，其他活動功能可繼續使用。',503)
    uid=user['id']
    day=now[:10]
    row=db.execute('SELECT day,uses FROM image_upload_budget WHERE member_id=?',(uid,)).fetchone()
    if row and row['day']==day and row['uses']>=12:
        raise EngagementError('今天的圖片上傳次數已用完。',429)
    total=db.execute('SELECT COALESCE(SUM(length(content)),0) FROM activity_covers').fetchone()[0]
    total+=db.execute('SELECT COALESCE(SUM(length(content)),0) FROM case_attachments').fetchone()[0]
    content=normalized(data)
    old=db.execute(f'SELECT length(content) FROM {table} WHERE {key}=?',(oid,)).fetchone()
    if total+len(content)-(old[0] if old else 0)>32*1024*1024:
        raise EngagementError('圖片儲存空間已滿，請稍後再試。',507)
    stamp_value=(current+timedelta(days=90)).isoformat(timespec='seconds') if cid else now
    db.execute(f"""INSERT INTO {table}({key},content,{stamp}) VALUES(?,?,?) ON CONFLICT({key})
        DO UPDATE SET content=excluded.content,{stamp}=excluded.{stamp}""",(oid,content,stamp_value))
    db.execute("""INSERT INTO image_upload_budget(member_id,day,uses) VALUES(?,?,?)
        ON CONFLICT(member_id) DO UPDATE SET day=excluded.day,uses=excluded.uses""",
        (uid,day,row['uses']+1 if row and row['day']==day else 1))
    if cid:
        audit(db,uid,oid,'attachment:uploaded',now)
    return {'ok':True}
