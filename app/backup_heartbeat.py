"""Optional external heartbeat, called only after encrypted artifact upload succeeds."""
import json
import os
import re
import time
import urllib.request
from urllib.parse import urlsplit


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, msg, headers, newurl):
        return None


def notify(url, *, opener=None, sleep=time.sleep):
    if not url:
        return {'ok': True, 'configured': False, 'reason': 'independent_monitor_not_configured'}
    try:
        parts = urlsplit(url)
        if (parts.scheme != 'https' or parts.netloc != 'hc-ping.com'
                or parts.query or parts.fragment
                or not re.fullmatch(r'/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', parts.path)):
            raise ValueError('Invalid heartbeat endpoint')
    except ValueError:
        return {'ok': False, 'configured': True, 'reason': 'invalid_monitor_configuration'}
    opener = opener or urllib.request.build_opener(NoRedirect())
    for attempt in range(3):
        try:
            request = urllib.request.Request(url, data=b'', method='POST', headers={'User-Agent': 'JoinNow-backup-heartbeat'})
            with opener.open(request, timeout=10) as response:
                if response.status != 200 or response.read(16).strip() != b'OK':
                    raise ValueError('Monitor did not acknowledge heartbeat')
            return {'ok': True, 'configured': True, 'reason': 'backup_heartbeat_acknowledged'}
        except Exception:
            # Exception text can contain the secret ping URL. Never print it.
            if attempt < 2:
                sleep(1)
    return {'ok': False, 'configured': True, 'reason': 'independent_monitor_unavailable'}


def main():
    result = notify(os.environ.get('JOINNOW_BACKUP_PING_URL', ''))
    print(json.dumps(result))
    return 0 if result['ok'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
