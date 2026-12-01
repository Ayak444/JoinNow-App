"""Recurring Taipei wall-clock availability, represented by weekday and HH:MM."""
import re
from datetime import datetime

from matching import MatchingError, TZ


MINUTES_PER_DAY = 1440
MINUTES_PER_WEEK = 7 * MINUTES_PER_DAY
TIME = re.compile(r'(?:[01][0-9]|2[0-3]):[0-5][0-9]')


def clean_weekly(slots):
    if not isinstance(slots, list) or len(slots) > 14:
        raise MatchingError('每週固定空檔最多設定 14 組。')
    cleaned = set()
    for slot in slots:
        if not isinstance(slot, dict) or set(slot) != {'day', 'start', 'end'}:
            raise MatchingError('每週固定空檔格式無效。')
        day, start, end = slot['day'], slot['start'], slot['end']
        if type(day) is not int or not 0 <= day <= 6 or not all(isinstance(t, str) and TIME.fullmatch(t) for t in (start, end)) or start == end:
            raise MatchingError('請為每組空檔選擇星期和不同的開始、結束時間。')
        cleaned.add((day, start, end))
    return [{'day': day, 'start': start, 'end': end} for day, start, end in sorted(cleaned)]


def weekly_ranges(slots):
    def minute(value):
        hours, minutes = map(int, value.split(':'))
        return hours * 60 + minutes

    ranges = []
    for slot in slots:
        start, end = minute(slot['start']), minute(slot['end'])
        if end < start:
            end += MINUTES_PER_DAY
        for offset in (-MINUTES_PER_WEEK, 0, MINUTES_PER_WEEK):
            base = slot['day'] * MINUTES_PER_DAY + offset
            ranges.append((base + start, base + end))
    merged = []
    for start, end in sorted(ranges):
        if merged and start <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


def fits_weekly(activity, ranges):
    if not activity['start'] or not activity['end'] or not ranges:
        return False
    def taipei(value):
        instant = datetime.fromisoformat(value)
        return instant.astimezone(TZ) if instant.tzinfo else instant.replace(tzinfo=TZ)

    start, end = taipei(activity['start']), taipei(activity['end'])
    if end <= start:
        return False
    minute = start.weekday() * MINUTES_PER_DAY + start.hour * 60 + start.minute + start.second / 60 + start.microsecond / 60000000
    finish = minute + (end - start).total_seconds() / 60
    return any(right - left >= MINUTES_PER_WEEK or left <= minute and finish <= right for left, right in ranges)
