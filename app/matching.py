"""Distance and explainable recommendation rules, without external services."""
import math
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path

TZ = timezone(timedelta(hours=8))
# Approximate reference points for distance estimates.
DISTRICTS = [
    dict(county=county, district=district, name=county + district, latitude=latitude, longitude=longitude)
    for county, districts in json.loads(Path(__file__).with_name('districts.json').read_text(encoding='utf-8'))['counties'].items()
    for district, (latitude, longitude) in districts.items()
]

PLACES = [
    dict(id=key, county=county, district=district, name=name, latitude=latitude, longitude=longitude,
         kind='area' if key in {'nantou', 'magong', 'jincheng'} else 'landmark')
    for key, county, district, name, latitude, longitude in (
        ('fengchia', '臺中市', '西屯區', '逢甲校園周邊', 24.1795, 120.6497),
        ('centralpark', '臺中市', '西屯區', '臺中中央公園周邊', 24.1883, 120.6586),
        ('calligraphy', '臺中市', '西區', '草悟道周邊', 24.1517, 120.6639),
        ('station', '臺中市', '中區', '臺中車站周邊', 24.1368, 120.6850),
        ('dakeng', '臺中市', '北屯區', '大坑九號步道周邊', 24.1810, 120.7350),
        ('science-museum', '臺中市', '北區', '國立自然科學博物館周邊', 24.157233, 120.66606),
        ('taipei', '臺北市', '中正區', '臺北車站周邊', 25.0478, 121.5170),
        ('taipei101', '臺北市', '信義區', '臺北 101', 25.0339, 121.5645),
        ('banqiao', '新北市', '板橋區', '板橋車站', 25.0141, 121.4633),
        ('tamsui', '新北市', '淡水區', '淡水老街周邊', 25.1692, 121.4384),
        ('keelung-port', '基隆市', '仁愛區', '基隆港海洋廣場', 25.1321, 121.7418),
        ('keelung-station', '基隆市', '中山區', '基隆車站', 25.1332, 121.7394),
        ('taoyuan', '桃園市', '桃園區', '桃園車站', 24.9891, 121.3134),
        ('daxi', '桃園市', '大溪區', '大溪老街周邊', 24.8842, 121.2883),
        ('hsinchu-gate', '新竹市', '東區', '迎曦門', 24.8048, 120.9696),
        ('hsinchu-station', '新竹市', '東區', '新竹車站', 24.8017, 120.9717),
        ('zhubei', '新竹縣', '竹北市', '高鐵新竹站', 24.8081, 121.0403),
        ('beitun', '新竹縣', '北埔鄉', '北埔老街周邊', 24.6991, 121.0562),
        ('miaoli', '苗栗縣', '苗栗市', '苗栗車站', 24.57, 120.8225),
        ('shengxing', '苗栗縣', '三義鄉', '勝興車站', 24.3883, 120.7829),
        ('changhua', '彰化縣', '彰化市', '彰化車站', 24.0818, 120.5385),
        ('lukang', '彰化縣', '鹿港鎮', '鹿港老街周邊', 24.058, 120.4326),
        ('nantou', '南投縣', '南投市', '南投市區', 23.9095, 120.684),
        ('sunmoon', '南投縣', '魚池鄉', '日月潭水社碼頭', 23.8655, 120.9119),
        ('douliu', '雲林縣', '斗六市', '斗六車站', 23.7117, 120.541),
        ('beigang', '雲林縣', '北港鎮', '北港朝天宮', 23.5678, 120.3043),
        ('chiayi', '嘉義市', '西區', '嘉義車站', 23.4792, 120.4414),
        ('hinoki', '嘉義市', '東區', '檜意森活村', 23.4865, 120.4546),
        ('taibao', '嘉義縣', '太保市', '高鐵嘉義站', 23.459, 120.323),
        ('alishan', '嘉義縣', '阿里山鄉', '阿里山車站', 23.51, 120.802),
        ('tainan', '臺南市', '東區', '臺南車站', 22.9971, 120.2129),
        ('chihkan', '臺南市', '中西區', '赤崁樓', 22.9974, 120.2025),
        ('kaohsiung', '高雄市', '三民區', '高雄車站', 22.6398, 120.3026),
        ('pier2', '高雄市', '鹽埕區', '駁二藝術特區', 22.6207, 120.2813),
        ('pingtung', '屏東縣', '屏東市', '屏東車站', 22.6691, 120.4869),
        ('hengchun', '屏東縣', '恆春鎮', '恆春古城周邊', 22.002, 120.7445),
        ('yilan', '宜蘭縣', '宜蘭市', '宜蘭車站', 24.7545, 121.7582),
        ('dongshan', '宜蘭縣', '羅東鎮', '羅東夜市周邊', 24.6767, 121.7675),
        ('hualien', '花蓮縣', '花蓮市', '花蓮車站', 23.9928, 121.6014),
        ('qixingtan', '花蓮縣', '新城鄉', '七星潭周邊', 24.0305, 121.6312),
        ('taitung', '臺東縣', '臺東市', '臺東車站', 22.7937, 121.1232),
        ('tiehua', '臺東縣', '臺東市', '鐵花村周邊', 22.7518, 121.1468),
        ('magong', '澎湖縣', '馬公市', '馬公市區', 23.5663, 119.5664),
        ('tianhou', '澎湖縣', '馬公市', '澎湖天后宮', 23.5647, 119.5634),
        ('jincheng', '金門縣', '金城鎮', '金城市區', 24.4324, 118.3173),
        ('juguang', '金門縣', '金城鎮', '莒光樓', 24.4254, 118.3167),
        ('nangan', '連江縣', '南竿鄉', '南竿福澳港', 26.1594, 119.939),
        ('beigan', '連江縣', '北竿鄉', '北竿芹壁聚落', 26.2241, 119.9836),
    )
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
                add('availability', 25, '完整落在搜尋時段')
            else:
                add('availability', 8, '與搜尋時段部分重疊，請確認時間')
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
