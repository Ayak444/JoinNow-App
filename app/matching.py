"""Distance and explainable recommendation rules, without external services."""
import math
from datetime import datetime, timedelta, timezone

TZ = timezone(timedelta(hours=8))
# Approximate district/campus reference points, not verified venue entrances.
PLACES = [
    {'id': 'fengchia', 'name': '逢甲校園周邊', 'latitude': 24.1795, 'longitude': 120.6497},
    {'id': 'centralpark', 'name': '臺中中央公園周邊', 'latitude': 24.1883, 'longitude': 120.6586},
    {'id': 'calligraphy', 'name': '草悟道周邊', 'latitude': 24.1517, 'longitude': 120.6639},
    {'id': 'station', 'name': '臺中車站周邊', 'latitude': 24.1368, 'longitude': 120.6850},
    {'id': 'dakeng', 'name': '大坑九號步道周邊', 'latitude': 24.1810, 'longitude': 120.7350},
    {'id': 'taipei', 'name': '臺北車站周邊', 'latitude': 25.0478, 'longitude': 121.5170},
]


class MatchingError(ValueError):
    pass


def number(value, minimum, maximum, label):
    if isinstance(value, bool) or not isinstance(value, (int, float, str)):
        raise MatchingError(f'{label}格式不正確')
    try:
        result = float(value)
    except (ValueError, TypeError):
        raise MatchingError(f'{label}格式不正確')
    if not math.isfinite(result) or not minimum <= result <= maximum:
        raise MatchingError(f'{label}須介於 {minimum} 至 {maximum}')
    return result


def coordinates(latitude, longitude):
    if latitude in (None, '') and longitude in (None, ''):
        return None
    return (number(latitude, -90, 90, '緯度'), number(longitude, -180, 180, '經度'))


def haversine(origin, destination):
    lat1, lng1, lat2, lng2 = map(math.radians, (*origin, *destination))
    value = math.sin((lat2-lat1)/2)**2 + math.cos(lat1)*math.cos(lat2)*math.sin((lng2-lng1)/2)**2
    return 6371.0088 * 2 * math.asin(math.sqrt(min(1, max(0, value))))


def moment(value):
    dt = datetime.fromisoformat(value)
    return dt.replace(tzinfo=TZ) if dt.tzinfo is None else dt.astimezone(TZ)


def overlaps(a_start, a_end, b_start, b_end):
    return moment(a_start) < moment(b_end) and moment(a_end) > moment(b_start)


def locate(items, origin, radius=None, include_online=True):
    result, unknown = [], 0
    for item in items:
        a = dict(item)
        destination = coordinates(a.get('latitude'), a.get('longitude'))
        distance = haversine(origin, destination) if origin and destination and not a['is_online'] else None
        a['distance_km'] = round(distance, 2) if distance is not None else None
        a['distance_status'] = 'online' if a['is_online'] else 'known' if distance is not None else 'no_coordinates' if not destination else 'no_origin'
        if a['is_online']:
            if not include_online:
                continue
        elif radius is not None:
            if distance is None:
                unknown += 1
                continue
            # Compare unrounded distance at the boundary.
            if distance > radius:
                continue
        result.append(a)
    return result, unknown


def recommend(items, preferences, history, blocked_ids, occupied, current_time):
    """Relative rule score (0..100), never a probability or AI confidence."""
    results, conflicts = [], 0
    has_window = bool(preferences.get('from') and preferences.get('to'))
    max_distance = preferences.get('max_distance', 10)
    for original in items:
        a = dict(original)
        if not a['joinable'] or a['id'] in blocked_ids:
            continue
        if a['start'] and any(overlaps(a['start'], a['end'], b['start'], b['end']) for b in occupied):
            conflicts += 1
            continue
        score, reasons, breakdown = 0, [], {}
        def add(key, points, text):
            nonlocal score
            breakdown[key] = points
            score += points
            reasons.append(text)
        if a['category'] in preferences.get('categories', []):
            add('interest', 40, '符合你的興趣')
        if has_window:
            if not a['start'] or not overlaps(a['start'], a['end'], preferences['from'], preferences['to']):
                continue
            if moment(a['start']) >= moment(preferences['from']) and moment(a['end']) <= moment(preferences['to']):
                add('availability', 25, '完整落在你的空閒時段')
            else:
                add('availability', 8, '與空閒時段部分重疊，請確認時間')
        if a['is_online']:
            add('distance', 12, '線上參與，不受距離限制')
        elif a['distance_km'] is not None and a['distance_km'] <= max_distance:
            points = max(1, round(20 * (1-a['distance_km']/max_distance)))
            add('distance', points, f'在你偏好的 {max_distance:g} 公里內' if 'max_distance' in preferences else '靠近你的探索起點')
        if a['category'] in history:
            add('history', 10, '你曾參與同類型活動')
        if a['urgency'] == 'urgent':
            add('urgency', 5, '即時需求，正在尋找夥伴')
        elif a['start'] and moment(a['start']) - current_time <= timedelta(days=7):
            add('urgency', 2, '近期就能一起出發')
        if not reasons:
            reasons.append('開放加入的新探索')
        a.update(recommendation_score=score, recommendation_reasons=reasons, score_breakdown=breakdown)
        results.append(a)
    results.sort(key=lambda a: (-a['recommendation_score'], a['start'], a['id']))
    return results, conflicts
