"""Isolated browser QA server. No access to the normal app database."""
import os
from pathlib import Path
import tempfile
import sys

if __name__=='__main__':
    with tempfile.TemporaryDirectory(prefix='joinnow-browser-') as directory:
        os.environ['JOINNOW_DB']=str(Path(directory)/'joinnow.sqlite3')
        import server
        sys.argv=['qa_server.py','--port','8011','--seed','--local-mail']
        server.run()
