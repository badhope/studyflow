#!/usr/bin/env python3
"""初始化 SurveyKing 的 MySQL 数据库（幂等，可重复执行）。

用法：
  python3 scripts/init-surveyking-mysql.py [--host 127.0.0.1] [--port 3306] [--user root] [--password ...]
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
    args = ap.parse_args()
    sql = SQL_FILE.read_text()
    conn = pymysql.connect(host=args.host, port=args.port, user=args.user, password=args.password,
                           charset='utf8mb4', autocommit=True, client_flag=CLIENT.MULTI_STATEMENTS)
    try:
        with conn.cursor() as cur:
            cur.execute(f'CREATE DATABASE IF NOT EXISTS `{args.database}` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci')
            cur.execute(f'USE `{args.database}`')
            cur.execute(sql)
            while cur.nextset():
                pass
            cur.execute('SELECT COUNT(*) FROM t_user')
            users = cur.fetchone()[0]
            cur.execute('SELECT COUNT(*) FROM t_project')
            projects = cur.fetchone()[0]
        print(f'SurveyKing MySQL 初始化完成：database={args.database} users={users} projects={projects}')
    finally:
        conn.close()

if __name__ == '__main__':
    main()
