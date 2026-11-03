"""AES-256-GCM mail envelopes. The key is external to the database and its backups."""
import base64
import hashlib
import json
import os

def key_bytes():
    try:key=base64.b64decode(os.environ.get('JOINNOW_QUEUE_KEY',''),altchars=b'-_',validate=True)
    except Exception:raise ValueError('JOINNOW_QUEUE_KEY must encode 32 random bytes') from None
    if len(key)!=32:raise ValueError('JOINNOW_QUEUE_KEY must encode 32 random bytes')
    return key

def key_id():return hashlib.sha256(key_bytes()).hexdigest()[:24]

def encrypt(payload,identifier):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    nonce=os.urandom(12);aad=('joinnow-mail-v1:'+identifier).encode()
    raw=json.dumps(payload,ensure_ascii=False,separators=(',',':')).encode()
    return base64.urlsafe_b64encode(nonce+AESGCM(key_bytes()).encrypt(nonce,raw,aad)).decode()

def decrypt(value,identifier):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    raw=base64.b64decode(value,altchars=b'-_',validate=True)
    result=json.loads(AESGCM(key_bytes()).decrypt(raw[:12],raw[12:],('joinnow-mail-v1:'+identifier).encode()))
    if not isinstance(result,dict):raise ValueError('Invalid mail envelope')
    return result
