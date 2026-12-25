#!/usr/bin/env python3
"""初始化 SurveyKing 的 MySQL 数据库（幂等，可重复执行）。

用法：
  python3 scripts/init-surveyking-mysql.py [--host 127.0.0.1] [--port 3306] [--user root] [--password ...] [--force]

默认幂等：数据库已有表时跳过初始化，不会覆盖已有考试数据；只有首次初始化或显式 --force 才会导入上游 init-mysql.sql。
环境变量也可：DB_HOST / DB_PORT / DB_USER / DB_PASS / SURVEYKING_DB_NAME
"""
import argparse, os, sys
from pathlib import Path
import pymysql
from pymysql.constants import CLIENT

ROOT = Path(__file__).resolve().parent.parent
SQL_FILE = ROOT / 'apps/surveyking/server/rdbms/src/main/resources/scripts/init-mysql.sql'

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--host', default=os.environ.get('DB_HOST', '127.0.0.1'))
    ap.add_argument('--port', type=int, default=int(os.environ.get('DB_PORT', '3306')))
    ap.add_argument('--user', default=os.environ.get('DB_USER', 'root'))
    ap.add_argument('--password', default=os.environ.get('DB_PASS', ''))
    ap.add_argument('--database', default=os.environ.get('SURVEYKING_DB_NAME', 'surveyking'))
    ap.add_argument('--force', action='store_true', help='强制重新导入 init-mysql.sql（会清空重建 SurveyKing 表）')
    args = ap.parse_args()
    sql = SQL_FILE.read_text()
    conn = pymysql.connect(host=args.host, port=args.port, user=args.user, password=args.password,
                           charset='utf8mb4', autocommit=True, client_flag=CLIENT.MULTI_STATEMENTS)
    try:
        with conn.cursor() as cur:
            cur.execute(f'CREATE DATABASE IF NOT EXISTS `{args.database}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci')
            cur.execute(f'USE `{args.database}`')
            cur.execute('SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=%s', [args.database])
            existing = cur.fetchone()[0]
            if existing and not args.force:
                cur.execute('SELECT COUNT(*) FROM t_user')
                users = cur.fetchone()[0]
                cur.execute('SELECT COUNT(*) FROM t_project')
                projects = cur.fetchone()[0]
                print(f'SurveyKing MySQL 已有 {existing} 张表，跳过初始化（保留现有数据；--force 可强制重建）：database={args.database} users={users} projects={projects}')
                return
            cur.execute(sql)
            while cur.nextset():
                pass
            cur.execute('SELECT COUNT(*) FROM t_user')
            users = cur.fetchone()[0]
            cur.execute('SELECT COUNT(*) FROM t_project')
            projects = cur.fetchone()[0]
        print(f'SurveyKing MySQL 初始化完成（{"force 重建" if args.force else "首次初始化"}）：database={args.database} tables={existing and ("重建后") or "新建"} users={users} projects={projects}')
    finally:
        conn.close()

if __name__ == '__main__':
    main()
