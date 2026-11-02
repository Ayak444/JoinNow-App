import ipaddress
import os
def effective(peer,header):
    try:
        address=ipaddress.ip_address(peer)
        trusted=any(address in ipaddress.ip_network(cidr.strip()) for cidr in os.environ.get('JOINNOW_TRUSTED_PROXY_CIDRS','').split(',') if cidr.strip())
        if trusted and header:return str(ipaddress.ip_address(header.strip()))
    except ValueError:pass
    return peer
