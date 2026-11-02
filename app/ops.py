"""Private operator CLI. Logs no credentials, mail addresses or mail contents."""
import argparse
import json
from pathlib import Path
import sys
import time
import operations
import server

def health():
    try:
        result=operations.health(server.DB_PATH)
        age=result['backup_age_seconds']
        result['ok']=result['ok'] and not result['mail'].get('failed',0) and age is not None and age<26*3600
        return result
    except Exception:return {'ok':False,'reason':'database_or_worker_unavailable'}

def main():
    parser=argparse.ArgumentParser();commands=parser.add_subparsers(dest='command',required=True)
    for name in ('backup','restore'):
        p=commands.add_parser(name);p.add_argument('--destination',type=Path,required=True)
        if name=='restore':p.add_argument('--backup',type=Path,required=True);p.add_argument('--revoke-sessions',action='store_true')
    commands.add_parser('health')
    p=commands.add_parser('watch');p.add_argument('--interval',type=int,default=30)
    args=parser.parse_args()
    if args.command=='watch':
        if not 5<=args.interval<=3600:parser.error('interval must be 5..3600 seconds')
        previous=None
        try:
            while True:
                result=health();signature=(result['ok'],result.get('worker_fresh'),bool(result.get('mail',{}).get('failed',0)))
                if signature!=previous:print(json.dumps({'event':'recovered' if result['ok'] else 'attention',**result}),flush=True);previous=signature
                time.sleep(args.interval)
        except KeyboardInterrupt:return 0
    if args.command=='backup':result=operations.backup(server.DB_PATH,args.destination)
    elif args.command=='restore':result=operations.restore(args.backup,args.destination,args.revoke_sessions)
    else:result=health()
    print(json.dumps(result,ensure_ascii=False,indent=2))
    return 1 if args.command=='health' and not result['ok'] else 0
if __name__=='__main__':sys.exit(main())
