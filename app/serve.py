"""Bounded HTTP application service intended behind the supplied HTTPS proxy."""
import ipaddress
import os
import threading
from http.server import ThreadingHTTPServer
import argparse
import sys
import service_env

class BoundedHTTPServer(ThreadingHTTPServer):
    request_queue_size=128
    daemon_threads=True
    def __init__(self,*args,**kwargs):self.slots=threading.BoundedSemaphore(32);super().__init__(*args,**kwargs)
    def process_request(self,request,address):
        if not self.slots.acquire(blocking=False):
            try:request.sendall(b'HTTP/1.0 503 Service Unavailable\r\nRetry-After: 2\r\nContent-Length: 0\r\n\r\n')
            finally:self.shutdown_request(request)
            return
        try:super().process_request(request,address)
        except BaseException:self.slots.release();raise
    def process_request_thread(self,*args):
        try:super().process_request_thread(*args)
        finally:self.slots.release()

if __name__=='__main__':
    parser=argparse.ArgumentParser(add_help=False);parser.add_argument('--env-file')
    args,remaining=parser.parse_known_args()
    if args.env_file:
        try:service_env.load(args.env_file,override=True)
        except (OSError,ValueError):parser.error('Cannot load environment file; check path, keys and KEY=VALUE syntax')
    sys.argv=[sys.argv[0],*remaining]
    import server
    for cidr in os.environ.get('JOINNOW_TRUSTED_PROXY_CIDRS','').split(','):
        if cidr.strip():ipaddress.ip_network(cidr.strip())
    server.ThreadingHTTPServer=BoundedHTTPServer;server.run()
