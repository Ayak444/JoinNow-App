"""Disposable local design fixtures. Never load cloud credentials or production data."""
from pathlib import Path
import argparse
import os
import sys
import tempfile

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port',type=int,default=8013)
    args=parser.parse_args()
    for key in list(os.environ):
        if key.startswith('JOINNOW_') or key in ('DATABASE_URL','GEMINI_API_KEY','OPENAI_API_KEY','BREVO_API_KEY','RENDER'):
            os.environ.pop(key,None)
    with tempfile.TemporaryDirectory(prefix='joinnow-design-qa-') as folder:
        os.environ.update(JOINNOW_DATABASE_BACKEND='sqlite',JOINNOW_DB=str(Path(folder)/'design.sqlite3'))
        print('QA database: '+os.environ['JOINNOW_DB'],flush=True)
        import server
        sys.argv=['design_qa_server.py','--host','127.0.0.1','--port',str(args.port),'--seed','--local-mail']
        server.run()

if __name__=='__main__':main()
