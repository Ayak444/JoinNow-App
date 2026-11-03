"""Minimal literal KEY=VALUE loader; never executes or expands secret values."""
import os
from pathlib import Path
import re

def load(path,override=False):
    values={}
    for number,line in enumerate(Path(path).read_text(encoding='utf-8-sig').splitlines(),1):
        line=line.strip()
        if not line or line.startswith('#'):continue
        if '=' not in line:raise ValueError(f'Invalid environment file line {number}')
        key,value=line.split('=',1);key=key.strip();value=value.strip()
        if not re.fullmatch(r'(?:JOINNOW_[A-Z0-9_]+|OPENAI_API_KEY|GEMINI_API_KEY|BREVO_API_KEY|DATABASE_URL)',key):raise ValueError(f'Unsupported environment variable on line {number}')
        if key in values:raise ValueError(f'Duplicate environment variable on line {number}')
        if value.startswith(('"',"'")):
            if len(value)<2 or value[-1]!=value[0]:raise ValueError(f'Unclosed quote on line {number}')
            value=value[1:-1]
        if '\x00' in value:raise ValueError(f'Invalid environment value on line {number}')
        values[key]=value
    # Parse fully before mutating. Explicit CLI files override declared variables.
    for key,value in values.items():
        if override:os.environ[key]=value
        else:os.environ.setdefault(key,value)
    return len(values)
