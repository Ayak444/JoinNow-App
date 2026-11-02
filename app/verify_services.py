"""Explicit live probes: no simulated success, no production account mutation."""
import argparse
from datetime import datetime,timezone
import json
import os
from pathlib import Path
import secrets
import sys
import tempfile
import drafting
import recovery

def main():
    p=argparse.ArgumentParser();p.add_argument('--smtp',action='store_true');p.add_argument('--smtp-recipient');p.add_argument('--openai',action='store_true');p.add_argument('--output',type=Path,required=True);args=p.parse_args()
    result={'time':datetime.now(timezone.utc).isoformat(),'smtp':{'status':'not_requested'},'openai':{'status':'not_requested'}}
    if args.smtp and not args.smtp_recipient:result['smtp']={'status':'blocked','reason':'Explicit test recipient and SMTP configuration required'}
    if args.smtp_recipient:
        if not recovery.configuration('',False)['available'] or os.environ.get('JOINNOW_MAIL_MODE')!='smtp':result['smtp']={'status':'blocked','reason':'SMTP/public HTTPS URL configuration missing'}
        else:
            probe=secrets.token_hex(6)
            try:
                recovery.deliver(recovery.MailJob(args.smtp_recipient,'','smtp',Path(tempfile.gettempdir()),'JoinNow｜郵件驗收 '+probe,'這是一封經明確指定收件者的驗收信。驗收碼：'+probe+'\n請由收件者確認實際收件；SMTP 接受不等於收件匣送達。'))
                result['smtp']={'status':'accepted_by_smtp','probe':probe,'inbox_receipt':'requires_recipient_confirmation'}
            except Exception as e:result['smtp']={'status':'failed','reason':type(e).__name__}
    if args.openai:
        if drafting.configuration()['mode']!='openai':result['openai']={'status':'blocked','reason':'OPENAI_API_KEY/JOINNOW_AI_MODEL missing'}
        else:
            try:
                data=drafting.draft('明天晚上八點在逢甲附近打羽球，缺兩個人。')
                result['openai']={'status':'passed' if data['mode']=='openai' and data['draft']['capacity']==3 else 'failed','model':os.environ.get('JOINNOW_AI_MODEL'),'mode':data['mode'],'capacity':data['draft']['capacity']}
            except Exception as e:result['openai']={'status':'failed','reason':type(e).__name__}
    args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(result,ensure_ascii=False))
    return 0 if all(r['status'] in ('passed','accepted_by_smtp','not_requested') for key,r in result.items() if key!='time') else 2
if __name__=='__main__':sys.exit(main())
