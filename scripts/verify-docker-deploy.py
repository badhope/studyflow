#!/usr/bin/env python3
"""Docker 部署静态预检（无 Docker 也可运行；有 Docker 时追加 compose config 校验）。

用法：python3 scripts/verify-docker-deploy.py
通过条件：
  1. deploy/docker-compose.yml 结构完整，mysql 挂载 SurveyKing 初始化 SQL；
  2. surveyking 使用 MySQL 环境变量并依赖 healthy 的 mysql；
  3. gateway-tls 使用 prod.conf.template，模板含 HTTPS / HSTS / SITE_DOMAIN；
  4. deploy/.env.example 含 SITE_DOMAIN 与 TLS_CERT_DIR；
  5. 本地 nginx 可对渲染后的模板做语法检查（如果本机有 nginx）。
"""
import os, re, shutil, subprocess, sys, tempfile
from pathlib import Path
import yaml

ROOT = Path(__file__).resolve().parent.parent
COMPOSE = ROOT / 'deploy/docker-compose.yml'
TEMPLATE = ROOT / 'deploy/nginx/prod.conf.template'
ENV_EXAMPLE = ROOT / 'deploy/.env.example'
INIT_SQL = ROOT / 'deploy/mysql/init/20-surveyking.sql'
CERT_README = ROOT / 'deploy/nginx/certs/README.md'

def main():
    errors = []
    def check(cond, label):
        print(('  PASS ' if cond else '  FAIL ') + label)
        if not cond: errors.append(label)

    print('== Compose 静态预检 ==')
    data = yaml.safe_load(COMPOSE.read_text())
    services = data.get('services', {})
    for name in ['mysql', 's3', 'playedu', 'ai-engine', 'integration', 'surveyking', 'kkfileview', 'gateway', 'gateway-http', 'gateway-tls']:
        check(name in services, f'包含服务 {name}')
    mysql = services.get('mysql', {}); sk = services.get('surveyking', {}); gt = services.get('gateway-tls', {}); gh = services.get('gateway-http', {})
    check(any('mysql/init' in str(v) and 'docker-entrypoint-initdb.d' in str(v) for v in mysql.get('volumes', [])), 'mysql 挂载 deploy/mysql/init 到初始化目录')
    check(INIT_SQL.exists() and 'CREATE DATABASE IF NOT EXISTS `surveyking`' in INIT_SQL.read_text() and 'CREATE TABLE' in INIT_SQL.read_text(), '20-surveyking.sql 含建库建表内容')
    sk_env = sk.get('environment', {})
    check('mysql:3306/surveyking' in str(sk_env.get('SPRING_DATASOURCE_URL', '')), 'SurveyKing 数据源指向 mysql:3306/surveyking')
    check(str(sk_env.get('SPRING_DATASOURCE_DRIVER_CLASS_NAME', '')) == 'com.mysql.cj.jdbc.Driver', 'SurveyKing 使用 MySQL 驱动')
    kk_env = services.get('kkfileview', {}).get('environment', {})
    kk_prohibit = str(kk_env.get('KK_PROHIBIT', ''))
    m = re.search(r':-([^}]+)\}', kk_prohibit)
    blocked = set((m.group(1) if m else kk_prohibit).split(','))
    cad_types = ['dwg', 'dxf', 'dwf', 'iges', 'igs', 'dwt', 'dng', 'ifc', 'dwfx', 'stl', 'cf2', 'plt']
    check(all(x in blocked for x in cad_types), 'kkFileView 默认通过 KK_PROHIBIT 禁用全部 CAD 扩展名（合规：未启用 aspose-cad 预览）')
    check('mysql' in (sk.get('depends_on') or {}), 'SurveyKing 依赖 MySQL 健康检查')
    check(str(sk_env.get('PROFILE', '')) == '${SURVEYKING_PROFILE:-mysql}', 'SurveyKing 通过镜像 ENTRYPOINT 使用的 PROFILE 激活 mysql（MySQL 数据源，避免回落到内置 H2）')
    check(str(sk_env.get('SK_DATABASE_INITIALIZED', '')) == 'true', 'SurveyKing 设置 SK_DATABASE_INITIALIZED=true，避免 /api/system 只返回 dbInitialized:false')
    check(gt.get('profiles') == ['tls'], 'gateway-tls 使用 tls profile')
    check(gh.get('profiles') == ['relay'], 'gateway-http 使用 relay profile')
    check(any('http-gateway.conf.template' in str(v) and '/etc/nginx/templates/' in str(v) for v in gh.get('volumes', [])), 'gateway-http 挂载中转源站 HTTP 模板')
    check(any('SITE_DOMAIN' in str(k) for k in (gh.get('environment') or {})), 'gateway-http 注入 SITE_DOMAIN')
    check(any('prod.conf.template' in str(v) and '/etc/nginx/templates/' in str(v) for v in gt.get('volumes', [])), 'gateway-tls 挂载生产 HTTPS 模板')
    check(any(':443' in str(p) for p in gt.get('ports', [])), 'gateway-tls 暴露 443 端口')

    print('== HTTPS 模板与配置预检 ==')
    tpl = TEMPLATE.read_text() if TEMPLATE.exists() else ''
    check('${SITE_DOMAIN}' in tpl, '模板使用 ${SITE_DOMAIN}')
    check('listen 443 ssl' in tpl and 'ssl_certificate /etc/nginx/certs/fullchain.pem' in tpl, '模板启用 443 SSL 与证书路径')
    check('Strict-Transport-Security' in tpl, '模板包含 HSTS 响应头')
    for sub in ['portal', 'study', 'h5', 'admin', 'exam', 'preview', 'livekit', 's3']:
        check(f'{sub}.${{SITE_DOMAIN}}' in tpl, f'模板包含 {sub}.${{SITE_DOMAIN}} 站点')
    check('default portal.${SITE_DOMAIN};' in tpl and 'return 301 https://$https_redirect_host$request_uri;' in tpl and all(f'{sub}.${{SITE_DOMAIN}}' in tpl for sub in ['portal', 'study', 'h5', 'admin', 'exam', 'preview', 'livekit', 's3']), 'HTTP 80 按子域跳转自身 HTTPS（未知域名回 portal）')
    env_txt = ENV_EXAMPLE.read_text()
    check('SITE_DOMAIN=' in env_txt and 'TLS_CERT_DIR=' in env_txt, '.env.example 含 SITE_DOMAIN / TLS_CERT_DIR')
    check(CERT_README.exists(), 'deploy/nginx/certs/README.md 存在')
    relay_tpl = (ROOT / 'deploy/nginx/http-gateway.conf.template').read_text() if (ROOT / 'deploy/nginx/http-gateway.conf.template').exists() else ''
    check('server_name ${SITE_DOMAIN};' in relay_tpl, '中转源站模板以根域 ${SITE_DOMAIN} 作为工作台主入口')
    for sub in ['pc', 'h5', 'admin', 'exam', 'preview', 'livekit', 's3', 'playedu.s3']:
        check(f'{sub}.${{SITE_DOMAIN}}' in relay_tpl, f'中转源站模板包含 {sub}.${{SITE_DOMAIN}} 站点')
    check('return 444;' in relay_tpl and 'X-Forwarded-Proto $forwarded_proto' in relay_tpl, '中转源站模板未知 Host 返回 444 并透传 X-Forwarded-Proto')
    check('KKFILEVIEW_PROHIBIT=' in env_txt and 'dwg' in env_txt and 'plt' in env_txt, '.env.example 含 KKFILEVIEW_PROHIBIT 默认禁用 CAD 扩展名')
    check('RUSTFS_SERVER_DOMAINS' in str(services.get('s3', {}).get('environment', {})), 'RustFS 配置 RUSTFS_SERVER_DOMAINS 支持桶虚拟主机访问')
    check('S3_SERVER_DOMAINS=' in env_txt and 'S3_REGION=' in env_txt, '.env.example 含 S3_SERVER_DOMAINS / S3_REGION')
    check('SRS_PUBLIC_RTMP_URL=' in env_txt and 'SRS_PUBLIC_RTMP_URL' in str(services.get('integration', {}).get('environment', {})), '直播推流地址通过 SRS_PUBLIC_RTMP_URL 注入 integration')
    check((ROOT / 'deploy/srs.conf').exists() and 'on_publish' in (ROOT / 'deploy/srs.conf').read_text() and '/opt/studyflow-srs/html' in (ROOT / 'deploy/srs.conf').read_text(), 'deploy/srs.conf 为香港 SRS 配置并启用发布鉴权')
    check((ROOT / 'deploy/systemd/studyflow-srs.service').exists(), 'deploy/systemd/studyflow-srs.service 存在')
    check('srs' not in services, '源站 compose 不再内置 SRS 服务（直播由香港 SRS 承担）')
    check((ROOT / 'integration/web/vendor/hls.min.js').exists() and (ROOT / 'integration/web/manifest.webmanifest').exists(), '内置 hls.js 与 PWA manifest')

    print('== 本地 nginx 渲染模板语法检查 ==')
    nginx = shutil.which('nginx')
    if not nginx:
        print('  SKIP 本机未安装 nginx，跳过模板语法检查')
    elif not tpl:
        print('  FAIL 模板不存在')
        errors.append('template missing')
    else:
        with tempfile.TemporaryDirectory(prefix='studyflow-nginx-check-') as td:
            td = Path(td); (td / 'logs').mkdir(); (td / 'tmp').mkdir()
            cert = td / 'cert.pem'; key = td / 'key.pem'
            subprocess.run(['openssl','req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=check.local','-keyout',str(key),'-out',str(cert)], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            rendered = tpl.replace('${SITE_DOMAIN}', 'study.example.com').replace('/etc/nginx/certs/fullchain.pem', str(cert)).replace('/etc/nginx/certs/privkey.pem', str(key)).replace('listen 80 ', 'listen 18080 ').replace('listen 443 ssl http2;', 'listen 18443 ssl http2;')
            (td / 'site.conf').write_text(rendered)
            main = f'''worker_processes 1; pid {td}/nginx.pid; error_log {td}/logs/error.log; events {{ worker_connections 64; }}
http {{ include /etc/nginx/mime.types; access_log off; client_body_temp_path {td}/tmp; proxy_temp_path {td}/tmp; fastcgi_temp_path {td}/tmp; uwsgi_temp_path {td}/tmp; scgi_temp_path {td}/tmp; include {td}/site.conf; }}
'''
            (td / 'main.conf').write_text(main)
            r = subprocess.run([nginx, '-t', '-c', str(td / 'main.conf')], capture_output=True, text=True)
            check(r.returncode == 0, '渲染后的 prod.conf.template 通过 nginx -t')
            if r.returncode != 0: print((r.stderr or r.stdout)[-500:])
            relay_src = ROOT / 'deploy/nginx/http-gateway.conf.template'
            if relay_src.exists():
                relay_rendered = relay_src.read_text().replace('${SITE_DOMAIN}', 'study.example.com').replace('listen 80', 'listen 18082')
                (td / 'relay.conf').write_text(relay_rendered)
                main_relay = f'''worker_processes 1; pid {td}/nginx-relay.pid; error_log {td}/logs/relay-error.log; events {{ worker_connections 64; }}
http {{ include /etc/nginx/mime.types; access_log off; client_body_temp_path {td}/tmp; proxy_temp_path {td}/tmp; fastcgi_temp_path {td}/tmp; uwsgi_temp_path {td}/tmp; scgi_temp_path {td}/tmp; include {td}/relay.conf; }}
'''
                (td / 'main-relay.conf').write_text(main_relay)
                rr = subprocess.run([nginx, '-t', '-c', str(td / 'main-relay.conf')], capture_output=True, text=True)
                check(rr.returncode == 0, '渲染后的 http-gateway.conf.template 通过 nginx -t')
                if rr.returncode != 0: print((rr.stderr or rr.stdout)[-500:])

    print('== Docker 运行时检查 ==')
    if not shutil.which('docker'):
        print('  SKIP 本机未安装 Docker，无法运行 docker compose config / 启动容器；请在部署主机执行：')
        print('       docker compose -f deploy/docker-compose.yml --env-file deploy/.env.example --profile core --profile live --profile tls config -q')
        print('       docker compose -f deploy/docker-compose.yml --env-file deploy/.env up -d')
    else:
        r = subprocess.run(['docker','compose','-f',str(COMPOSE),'--env-file',str(ENV_EXAMPLE),'--profile','core','--profile','live','--profile','tls','config','-q'], capture_output=True, text=True)
        check(r.returncode == 0, 'docker compose config -q 通过')
        if r.returncode != 0: print((r.stderr or r.stdout)[-600:])

    print('== 结果 ==')
    if errors:
        print(f'FAILED {len(errors)} 项：' + '；'.join(errors)); sys.exit(1)
    print('全部静态预检通过')

if __name__ == '__main__':
    main()
