#!/usr/bin/env python3
"""学习不通 v1.2.0 仓内 Playwright 冒烟脚本（只读，不写业务数据）。
用法：SF_BASE=https://study.badhope.top SF_STUDENT_EMAIL=... SF_STUDENT_PASSWORD=... SF_TEACHER_EMAIL=... SF_TEACHER_PASSWORD=... python3 scripts/e2e-studyflow.py
依赖：pip install playwright && playwright install chromium（或设置 CHROMIUM_PATH）。未设置账号时仅测游客登录页与公开健康检查。"""
import os, sys
from playwright.sync_api import sync_playwright

BASE = os.environ.get('SF_BASE', 'https://study.badhope.top').rstrip('/') + '/'
CHROME = os.environ.get('CHROMIUM_PATH') or None

def check(pg, label):
    errs = []
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
    return errs

def login(pg, email, pw):
    pg.goto(BASE, wait_until='domcontentloaded'); pg.wait_for_timeout(1000)
    pg.fill('#login-email', email); pg.fill('#login-password', pw); pg.click('button[type=submit]'); pg.wait_for_timeout(1600)

def run():
    failed = 0
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=CHROME, headless=True, args=['--no-sandbox', '--ignore-certificate-errors'])
        for label, email, pw, hashes, vp in [
            ('guest', '', '', ['#/login'], {'width': 1440, 'height': 1000}),
            ('student', os.environ.get('SF_STUDENT_EMAIL', ''), os.environ.get('SF_STUDENT_PASSWORD', ''), ['#/student', '#/messages', '#/my-certs', '#/obe', '#/learn'], {'width': 1440, 'height': 1000}),
            ('student-mobile', os.environ.get('SF_STUDENT_EMAIL', ''), os.environ.get('SF_STUDENT_PASSWORD', ''), ['#/student', '#/obe'], {'width': 390, 'height': 844}),
            ('teacher', os.environ.get('SF_TEACHER_EMAIL', ''), os.environ.get('SF_TEACHER_PASSWORD', ''), ['#/teacher', '#/admin', '#/teacher/studio', '#/teacher/class/1'], {'width': 1440, 'height': 1000}),
        ]:
            if email == '' and label != 'guest':
                continue
            ctx = browser.new_context(viewport=vp, ignore_https_errors=True); pg = ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)[:200]))
            pg.on('console', lambda m: errs.append('console: ' + m.text[:200]) if (m.type == 'error' and not (label == 'guest' and '401' in m.text)) else None)
            bad = []
            pg.on('response', lambda r: bad.append(f'{r.status} {r.url}') if r.status >= 500 else None)
            if label != 'guest': login(pg, email, pw)
            for h in hashes:
                errs.clear(); bad.clear(); pg.goto(BASE + h, wait_until='domcontentloaded'); pg.wait_for_timeout(1500)
                ov = pg.evaluate('document.documentElement.scrollWidth - window.innerWidth')
                ok = (not errs) and (not bad) and ov <= 1
                print(('PASS' if ok else 'FAIL'), label, h, 'overflow=', ov, 'errors=', len(errs), '5xx=', len(bad))
                if not ok:
                    failed += 1
                    for e in (errs + bad)[:3]: print('  ', e)
            ctx.close()
        browser.close()
    sys.exit(1 if failed else 0)

if __name__ == '__main__':
    run()
