"""Explicit live probes and offline preflight. Reports never include secret values."""
import argparse
from datetime import datetime,timezone,timedelta
from email.utils import parseaddr
import json
import os
from pathlib import Path
import re
import secrets
import smtplib
import ssl
import sys
import tempfile
import service_env
import drafting
import recovery

def preflight():
    missing=[key for key in ('JOINNOW_SMTP_HOST','JOINNOW_MAIL_FROM') if not os.environ.get(key,'').strip()]
    invalid=[]
    if os.environ.get('JOINNOW_MAIL_MODE')!='smtp':invalid.append('JOINNOW_MAIL_MODE')
    if os.environ.get('JOINNOW_SMTP_TLS','starttls') not in ('starttls','ssl'):invalid.append('JOINNOW_SMTP_TLS')
    try:
        if not 1<=int(os.environ.get('JOINNOW_SMTP_PORT','465' if os.environ.get('JOINNOW_SMTP_TLS')=='ssl' else '587'))<=65535:raise ValueError()
    except ValueError:invalid.append('JOINNOW_SMTP_PORT')
    sender=os.environ.get('JOINNOW_MAIL_FROM','')
    if sender and ('\r' in sender or '\n' in sender or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',parseaddr(sender)[1])):invalid.append('JOINNOW_MAIL_FROM')
    if os.environ.get('JOINNOW_SMTP_USER') and not os.environ.get('JOINNOW_SMTP_PASSWORD'):missing.append('JOINNOW_SMTP_PASSWORD')
    if os.environ.get('JOINNOW_SMTP_PASSWORD') and not os.environ.get('JOINNOW_SMTP_USER'):missing.append('JOINNOW_SMTP_USER')
    from urllib.parse import urlsplit
    try:
        parts=urlsplit(os.environ.get('JOINNOW_PUBLIC_URL','').rstrip('/'))
        link_ready=parts.scheme=='https' and bool(parts.hostname) and not(parts.username or parts.password or parts.query or parts.fragment or parts.path)
    except ValueError:link_ready=False
    links={'status':'ready' if link_ready else 'blocked','missing_or_invalid':[] if link_ready else ['JOINNOW_PUBLIC_URL'],'scope':'account_links_only; SMTP probe contains no links'}
    smtp={'status':'ready' if not missing and not invalid else 'blocked','missing':missing,'invalid':invalid}
    missing=[key for key in ('OPENAI_API_KEY','JOINNOW_AI_MODEL') if not os.environ.get(key,'').strip()]
    openai={'status':'ready' if not missing else 'blocked','missing':missing}
    missing=[key for key in ('GEMINI_API_KEY',) if not os.environ.get(key,'').strip()]
    if not os.environ.get('JOINNOW_GEMINI_MODEL','gemini-3.1-flash-lite').strip():missing.append('JOINNOW_GEMINI_MODEL')
    brevo_missing=[key for key in ('BREVO_API_KEY','JOINNOW_MAIL_FROM') if not os.environ.get(key,'').strip()]
    brevo_invalid=['JOINNOW_MAIL_FROM'] if sender and ('\r' in sender or '\n' in sender or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',parseaddr(sender)[1])) else []
    brevo={'status':'ready' if not brevo_missing and not brevo_invalid else 'blocked','missing':brevo_missing,'invalid':brevo_invalid}
    return {'account_links':links,'smtp':smtp,'brevo':brevo,'openai':openai,'gemini':{'status':'ready' if not missing else 'blocked','missing':missing},'network_requests':0}

def failure(error):
    if isinstance(error,smtplib.SMTPAuthenticationError):reason='smtp_authentication_failed'
    elif isinstance(error,smtplib.SMTPRecipientsRefused):reason='smtp_recipient_rejected'
    elif isinstance(error,smtplib.SMTPSenderRefused):reason='smtp_sender_rejected'
    elif isinstance(error,ssl.SSLError):reason='tls_verification_failed'
    elif isinstance(error,TimeoutError):reason='network_timeout'
    else:reason='delivery_or_connection_failed'
    return {'status':'failed','reason':reason}

def verify_ai(provider):
    previous=os.environ.get('JOINNOW_AI_PROVIDER');os.environ['JOINNOW_AI_PROVIDER']=provider
    try:
        current=datetime.now(drafting.TZ);data=drafting.draft('明天晚上八點在逢甲附近打羽球，缺兩個人。',current)
        fields=data['draft'];start=datetime.fromisoformat(fields['start']) if fields['start'] else None
        assertions={'real_provider_response':data['mode']==provider,'capacity_includes_host':fields['capacity']==3,'category':fields['category']=='運動健身','location':'逢甲' in (fields['location'] or ''),'taipei_start':bool(start and start.date()==(current+timedelta(days=1)).date() and start.hour==20 and start.minute==0 and start.utcoffset()==timedelta(hours=8))}
        return {'status':'passed' if all(assertions.values()) else 'failed','provider':provider,'checks':assertions,'reason':None if all(assertions.values()) else 'fallback_or_field_validation_failed'}
    except Exception:return {'status':'failed','reason':'live_request_or_validation_failed','provider':provider}
    finally:
        if previous is None:os.environ.pop('JOINNOW_AI_PROVIDER',None)
        else:os.environ['JOINNOW_AI_PROVIDER']=previous

def main(argv=None):
    p=argparse.ArgumentParser();p.add_argument('--env-file',type=Path);p.add_argument('--check-only',action='store_true');p.add_argument('--smtp',action='store_true');p.add_argument('--smtp-recipient');p.add_argument('--openai',action='store_true');p.add_argument('--gemini',action='store_true');p.add_argument('--brevo',action='store_true');p.add_argument('--brevo-recipient');p.add_argument('--output',type=Path,required=True);args=p.parse_args(argv)
    if args.env_file:
        try:service_env.load(args.env_file,override=True)
        except (OSError,ValueError):p.error('Cannot load environment file; check path, keys and KEY=VALUE syntax')
    if args.smtp_recipient and not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',args.smtp_recipient):p.error('Use exactly one valid SMTP test recipient')
    if args.brevo_recipient and not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',args.brevo_recipient):p.error('Use exactly one valid Brevo test recipient')
    checks=preflight()
    result={'time':datetime.now(timezone.utc).isoformat(),'preflight':checks,'smtp':{'status':'not_requested'},'openai':{'status':'not_requested'},'gemini':{'status':'not_requested'},'brevo':{'status':'not_requested'}}
    if args.check_only:
        selected=[]
        if args.smtp or args.smtp_recipient:selected.append('smtp')
        if args.brevo or args.brevo_recipient:selected.append('brevo')
        if args.openai:selected.append('openai')
        if args.gemini:selected.append('gemini')
        if not selected:
            selected.append('brevo' if os.environ.get('JOINNOW_MAIL_MODE')=='brevo' else 'smtp')
            provider=os.environ.get('JOINNOW_AI_PROVIDER','openai')
            if provider in ('openai','gemini'):selected.append(provider)
        for key in selected:result[key]=checks[key]
    else:
        if not (args.smtp or args.smtp_recipient or args.openai or args.gemini or args.brevo or args.brevo_recipient):p.error('Select --check-only, --smtp-recipient, --brevo-recipient, --openai or --gemini')
        if args.smtp or args.smtp_recipient:
            if checks['smtp']['status']!='ready':result['smtp']=checks['smtp']
            elif not args.smtp_recipient:result['smtp']={'status':'blocked','reason':'explicit_test_recipient_required'}
            else:
                probe=secrets.token_hex(6)
                try:
                    recovery.deliver(recovery.MailJob(args.smtp_recipient,'','smtp',Path(tempfile.gettempdir()),'JoinNow｜郵件驗收 '+probe,'這是一封經明確指定收件者的驗收信。驗收碼：'+probe+'\n請由收件者確認實際收件；SMTP 接受不等於收件匣送達。'))
                    result['smtp']={'status':'accepted_by_smtp','probe':probe,'inbox_receipt':'requires_recipient_confirmation'}
                except Exception as error:result['smtp']=failure(error)
        if args.brevo or args.brevo_recipient:
            if checks['brevo']['status']!='ready':result['brevo']=checks['brevo']
            elif not args.brevo_recipient:result['brevo']={'status':'blocked','reason':'explicit_test_recipient_required'}
            else:
                probe=secrets.token_hex(6)
                try:
                    recovery.deliver(recovery.MailJob(args.brevo_recipient,'','brevo',Path(tempfile.gettempdir()),'JoinNow｜郵件驗收 '+probe,'這是一封經明確指定收件者的驗收信。驗收碼：'+probe+'\n請檢查收件匣／垃圾郵件；供應商接受不等於實際收到。'))
                    result['brevo']={'status':'accepted_by_provider','probe':probe,'inbox_receipt':'requires_recipient_confirmation'}
                except Exception:result['brevo']={'status':'failed','reason':'provider_delivery_failed'}
        for provider,requested in (('openai',args.openai),('gemini',args.gemini)):
            if requested:result[provider]=checks[provider] if checks[provider]['status']!='ready' else verify_ai(provider)
    args.output.parent.mkdir(parents=True,exist_ok=True);args.output.write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf-8');print(json.dumps(result,ensure_ascii=False))
    statuses=[result[key]['status'] for key in ('smtp','openai','gemini','brevo')]
    return 0 if all(status in ('passed','accepted_by_smtp','accepted_by_provider','not_requested','ready') for status in statuses) else 2
if __name__=='__main__':sys.exit(main())
