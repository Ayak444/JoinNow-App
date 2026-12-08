"""Private drafts, reusable activity templates, and creation preferences."""
import json
import re
import secrets
from drafting import valid_answers


UNHANDLED = object()
TEXT_FIELDS = {'title': 200, 'location': 200, 'description': 4000, 'conditions': 2000, 'equipment': 100, 'fee_details': 300}
ACTIVITY_CARD_DEFAULTS = {'fee_per_person': None, 'beginner_friendly': 0, 'equipment': '', 'fee_details': ''}
DEFAULT_FIELDS = {'place_mode', 'location', 'category', 'capacity', 'description',
                  'default_time', 'duration', 'deadline_minutes', 'locations', 'region', 'cancel_notice_minutes'}
DRAFT_FIELDS = set(TEXT_FIELDS) | {'category', 'urgency', 'start', 'end', 'deadline',
    'poll_slots', 'capacity', 'place_mode', 'time_pending', 'latitude', 'longitude', 'publish_mode', 'series_interval',
    'series_count', 'approval_required', 'offer_minutes', 'cancel_notice_minutes', 'fee_per_person','beginner_friendly','draft_assistant'}
TEMPLATE_FIELDS = set(TEXT_FIELDS) | {'category', 'urgency', 'capacity', 'place_mode',
    'duration', 'deadline_minutes', 'latitude', 'longitude', 'approval_required', 'offer_minutes', 'cancel_notice_minutes', 'fee_per_person','beginner_friendly'}
DATE_INPUT = re.compile(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}')


def valid_fee(value):
    return value is None or type(value) is int and 0 <= value <= 1000000


def activity_card_defaults(activity):
    fields={key:activity.get(key,default) for key,default in ACTIVITY_CARD_DEFAULTS.items()}
    fields['beginner_friendly']=bool(fields['beginner_friendly'])
    return fields


class CompositionError(Exception):
    def __init__(self, message, status=400):
        self.message, self.status = message, status


def clean(data, fields, categories):
    if not isinstance(data, dict) or data.keys() - fields:
        raise CompositionError('活動設定包含無法辨識的欄位。')
    result = {}
    for key, value in data.items():
        if key in TEXT_FIELDS:
            if not isinstance(value, str) or len(value) > TEXT_FIELDS[key]:
                raise CompositionError('活動文字太長或格式錯誤。')
        elif key == 'draft_assistant':
            if not valid_answers(value):
                raise CompositionError('輔助解析草稿格式錯誤。')
        elif key == 'poll_slots':
            if not isinstance(value,list) or len(value)>5 or any(not isinstance(slot,dict) or set(slot)!={'start','finish'}
                or any(not isinstance(v,str) or (v and not DATE_INPUT.fullmatch(v)) for v in slot.values()) for slot in value):
                raise CompositionError('候選時段草稿格式錯誤。')
        elif key == 'locations':
            if not isinstance(value, list) or len(value) > 6 or any(
                not isinstance(place, str) or not place.strip() or len(place) > 200 for place in value
            ):
                raise CompositionError('常用地點最多 6 筆，每筆最多 200 字。')
            value = list(dict.fromkeys(place.strip() for place in value))
        elif key in ('capacity','duration','deadline_minutes'):
            minimum, maximum = {'capacity': (2, 500), 'duration': (15, 10080),
                                'deadline_minutes': (0, 10080)}[key]
            if key == 'capacity' and fields is DRAFT_FIELDS and isinstance(value, str) and len(value) <= 8:
                pass  # Preserve incomplete form input. Publication still validates the capacity.
            elif type(value) is not int or not minimum <= value <= maximum:
                raise CompositionError('請確認總人數、活動時長和截止設定。')
        elif key in ('offer_minutes','cancel_notice_minutes'):
            minimum,maximum=(15,1440) if key=='offer_minutes' else (0,10080)
            if fields is DRAFT_FIELDS and isinstance(value,str) and len(value)<=6:
                pass
            elif type(value) is not int or not minimum<=value<=maximum:
                raise CompositionError(f'期限須介於 {minimum:,} 至 {maximum:,} 分鐘。')
        elif key == 'fee_per_person':
            if not (fields is DRAFT_FIELDS and isinstance(value,str) and len(value)<=12) and not valid_fee(value):
                raise CompositionError('每人費用須為有效的新臺幣整數。')
        elif key in ('time_pending','approval_required','beginner_friendly'):
            if type(value) is not bool:
                raise CompositionError('活動選項格式錯誤。')
        elif key in ('start','end','deadline'):
            if not isinstance(value, str) or (value and not DATE_INPUT.fullmatch(value)):
                raise CompositionError('草稿時間格式錯誤。')
        elif key in ('latitude','longitude','series_count'):
            if not isinstance(value, str) or len(value) > 30:
                raise CompositionError('草稿數值格式錯誤。')
        else:
            choices = {'category': (*categories, ''), 'urgency': ('urgent','soon','long'),
                'place_mode': ('venue','online','pending'), 'publish_mode': ('single','series'),
                'series_interval': ('1','2','4'), 'default_time': ('','soon','tonight','tomorrow','weekend')}
            if key == 'region':
                if not isinstance(value, str) or len(value) > 80:
                    raise CompositionError('常用地區最多 80 字。')
            elif value not in choices[key]:
                raise CompositionError('選擇的活動設定無效。')
        result[key] = value
    return result


def reusable(fields):
    """Keep meeting details with the original occurrence, independent of the form used."""
    values = dict(fields)
    if values.get('place_mode') == 'online':
        values['location'] = ''
    for key in TEXT_FIELDS:
        if key in values:
            values[key] = re.sub(r'https?://[^\s，。；、<>"\']+', '', values[key], flags=re.IGNORECASE).strip()
    if values.get('place_mode') != 'venue' or not values.get('location'):
        values.update(latitude='', longitude='')
    return values


def get(db, member, key, fallback=None):
    row = db.execute('SELECT payload FROM activity_composition WHERE member_id=? AND entry_key=?',
                     (member, key)).fetchone()
    return json.loads(row['payload']) if row else fallback


def save(db, member, key, value, updated):
    db.execute("""INSERT INTO activity_composition(member_id, entry_key, payload, updated)
                  VALUES(?,?,?,?) ON CONFLICT(member_id, entry_key)
                  DO UPDATE SET payload=excluded.payload, updated=excluded.updated""",
               (member, key, json.dumps(value, ensure_ascii=False), updated))


def clear_draft(db, member, revision):
    draft = get(db, member, 'draft')
    if draft and draft['revision'] == revision:
        db.execute("DELETE FROM activity_composition WHERE member_id=? AND entry_key='draft'", (member,))


def route(db, path, method, data, member, updated, categories):
    if path == '/api/composition' and method == 'GET':
        entries = db.execute('SELECT entry_key,payload FROM activity_composition WHERE member_id=? ORDER BY updated DESC,entry_key', (member,)).fetchall()
        content = {row['entry_key']: json.loads(row['payload']) for row in entries}
        locations = db.execute("""SELECT location FROM activities WHERE host_id=? AND is_online=0
            AND location<>'地點待協調' ORDER BY id DESC LIMIT 12""", (member,))
        return {'draft': content.get('draft'), 'defaults': content.get('defaults', {}),
                'templates': [value for key,value in content.items() if key.startswith('template:')],
                'recent_titles': [r[0] for r in db.execute('SELECT title FROM activities WHERE host_id=? GROUP BY title ORDER BY MAX(id) DESC LIMIT 5',(member,))],
                'recent_places': list(dict.fromkeys(row['location'] for row in locations))[:4]}
    if path == '/api/composition/draft' and method == 'PATCH':
        current = get(db, member, 'draft')
        revision = data.get('revision')
        if revision != (current['revision'] if current else None):
            raise CompositionError('另一個分頁已更新草稿。重新開啟發布視窗可讀取最新版本。', 409)
        if data.get('fields') is None:
            if current:
                clear_draft(db, member, revision)
            return {'draft': None}
        draft = {'revision': secrets.token_hex(16), 'fields': clean(data['fields'], DRAFT_FIELDS, categories)}
        save(db, member, 'draft', draft, updated)
        return {'draft': draft}
    if path == '/api/composition/defaults' and method == 'PATCH':
        defaults = clean(data, DEFAULT_FIELDS, categories)
        defaults = reusable(defaults)
        # Coordinates are deliberately omitted from reusable personal preferences.
        defaults.pop('latitude', None)
        defaults.pop('longitude', None)
        save(db, member, 'defaults', defaults, updated)
        return defaults
    match = re.fullmatch(r'/api/composition/templates(?:/([a-f0-9]{32})(/remove)?)?', path)
    if not match:
        return UNHANDLED
    identifier, remove = match.groups()
    if identifier and not get(db, member, 'template:'+identifier):
        raise CompositionError('找不到活動模板。', 404)
    if identifier and remove and method == 'POST':
        db.execute('DELETE FROM activity_composition WHERE member_id=? AND entry_key=?',
                   (member, 'template:'+identifier))
        return {'ok': True}
    if (identifier and method != 'PATCH') or (not identifier and method != 'POST') or remove:
        raise CompositionError('不支援此操作。', 405)
    if not identifier and db.execute("SELECT COUNT(*) FROM activity_composition WHERE member_id=? AND entry_key LIKE ?", (member,'template:%')).fetchone()[0] >= 30:
        raise CompositionError('最多儲存 30 個活動模板。', 409)
    name = data.get('name')
    if not isinstance(name, str) or not name.strip() or len(name) > 80:
        raise CompositionError('請輸入 1～80 字的模板名稱。')
    identifier = identifier or secrets.token_hex(16)
    template = {'id': identifier, 'name': name.strip(), 'fields': reusable(clean(data.get('fields'), TEMPLATE_FIELDS, categories))}
    save(db, member, 'template:'+identifier, template, updated)
    return template
