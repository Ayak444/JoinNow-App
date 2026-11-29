"""Assign JoinNow roles from a trusted deployment operator shell."""
import argparse

import moderation
import server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('member_id', type=int)
    parser.add_argument('role', choices=('USER','MODERATOR','ADMIN'))
    options = parser.parse_args()
    with server.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        row = db.execute('SELECT role FROM members WHERE id=?',(options.member_id,)).fetchone()
        if not row:
            parser.error('找不到該會員編號')
        if row['role'] != options.role:
            db.execute('UPDATE members SET role=? WHERE id=?',(options.role,options.member_id))
            moderation.audit(db,None,None,'role',server.stamp(),{
                'member_id':options.member_id,'previous':row['role'],'role':options.role})
    print(f'會員 #{options.member_id} · {options.role}')


if __name__ == '__main__':
    main()
