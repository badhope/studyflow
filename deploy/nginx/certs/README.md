# HTTPS 证书目录

生产部署时把证书放在本目录（或通过 `deploy/.env` 的 `TLS_CERT_DIR` 指向实际目录）：

- `fullchain.pem`：完整证书链
- `privkey.pem`：私钥（权限建议 600）

`deploy/docker-compose.yml` 的 `gateway-tls` 服务会挂载到这里，并由 `deploy/nginx/prod.conf.template` 按 `SITE_DOMAIN` 生成 HTTPS 与 HTTP 跳转配置。证书与私钥不要提交到公开仓库。
