"""Consistent SQLite backup, including committed data still in WAL."""
import argparse
from pathlib import Path
import sqlite3
import server

parser = argparse.ArgumentParser()
parser.add_argument('destination', type=Path)
args = parser.parse_args()
if args.destination.exists():
    parser.error('備份目的檔已存在，請使用新檔名')
args.destination.parent.mkdir(parents=True, exist_ok=True)
with server.connect() as source, sqlite3.connect(args.destination) as target:
    source.backup(target)
    assert target.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
print(f'Backup verified: {args.destination.resolve()}')
