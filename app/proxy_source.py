import ipaddress
import os
def effective(peer,header):
    try:
        address=ipaddress.ip_address(peer)
        trusted=any(address in ipaddress.ip_network(cidr.strip()) for cidr in os.environ.get('JOINNOW_TRUSTED_PROXY_CIDRS','').split(',') if cidr.strip())
        if trusted and header:return str(ipaddress.ip_address(header.strip()))
    except ValueError:pass
    return peer


def render_client(peer,cloudflare_header):
    """Render public ingress always traverses Cloudflare. Never trust a client XFF list.

    Activate only on Render's private ingress socket; generic deployments retain CIDR policy.
    """
    if os.environ.get('RENDER')!='true':return peer
    try:
        address=ipaddress.ip_address(peer)
        internal=any(address in ipaddress.ip_network(cidr) for cidr in ('10.0.0.0/8','172.16.0.0/12','192.168.0.0/16','fc00::/7'))
        client=ipaddress.ip_address((cloudflare_header or '').strip())
        if internal and client.is_global:return str(client)
    except ValueError:pass
    return peer
