"""Disposable-schema PostgreSQL regression suite. Never uses the production schema."""
import base64
import os
from pathlib import Path
import sys
import unittest
import uuid

def main():
    parser=__import__('argparse').ArgumentParser(description=__doc__)
    parser.add_argument('--url',default=os.environ.get('JOINNOW_TEST_DATABASE_URL',''))
    args=parser.parse_args()
    if not args.url:parser.error('Set JOINNOW_TEST_DATABASE_URL to a disposable PostgreSQL database')
    os.environ.update(JOINNOW_DATABASE_BACKEND='postgres',DATABASE_URL=args.url,
        JOINNOW_PG_SCHEMA='joinnow_test_'+uuid.uuid4().hex,
        JOINNOW_QUEUE_KEY=base64.urlsafe_b64encode(os.urandom(32)).decode())
    # Tests only permit plaintext PostgreSQL for a literal loopback test host.
    os.environ['JOINNOW_PG_ALLOW_LOCAL']='1'
    for key in ('OPENAI_API_KEY','GEMINI_API_KEY','BREVO_API_KEY','JOINNOW_AI_PROVIDER','JOINNOW_MAIL_MODE','JOINNOW_SECURE_COOKIE'):os.environ.pop(key,None)
    sys.path.insert(0,str(Path(__file__).resolve().parent))
    import database
    excluded={'test_schema_upgrade_is_idempotent','test_complete_backup_restore_includes_private_spool','test_restore_rejects_tampering'}
    def leaves(suite):
        for item in suite:
            if isinstance(item,unittest.TestSuite):yield from leaves(item)
            elif item._testMethodName not in excluded:yield item
    try:
        suite=unittest.TestSuite(leaves(unittest.defaultTestLoader.discover(str(Path(__file__).parent),pattern='test_*.py')))
        result=unittest.TextTestRunner(verbosity=2).run(suite)
    finally:
        # Exact random schema, created by this test invocation only.
        with database.connect() as db:db.raw.execute('DROP SCHEMA IF EXISTS "'+os.environ['JOINNOW_PG_SCHEMA']+'" CASCADE')
    return 0 if result.wasSuccessful() and result.testsRun and not result.skipped else 1

if __name__=='__main__':raise SystemExit(main())
