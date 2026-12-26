# v0.1.4 许可证合规清单收口与 kkFileView CAD 默认禁用

> 日期：2026-12-26。对应版本 `0.1.4`（`integration/server` 与 `apps/ai-engine` 对齐）。本轮把项目计划里一直未勾选的 `docs/licenses.md`「合规检查清单（交付前逐项过）」逐项核验并关闭，同时修复核验中发现的 kkFileView 默认启用 aspose-cad 预览的合规缺口。

## 1. 剩余计划盘点

README 路线图当时只剩两项未完成：

1. **部署主机运行时实测 + 真实公网域名 HTTPS 上线**：仍需一台可运行 Docker 的部署主机与已解析公网域名（本轮尝试见第 4 节，环境限制仍在）。
2. **许可证合规检查清单 8 项**：`docs/licenses.md` 列出的 8 项从未逐项复核勾选——本轮全部核验并完成。

## 2. 合规清单逐项结果

| 清单项 | 核验证据 | 结果 |
|---|---|---|
| `apps/playedu` 未删除 / 篡改版权标识、官网链接与 LICENSE | `apps/playedu/LICENSE` 存在；`playedu-pc` / `playedu-admin` 页脚保留 `playeduos.com` 链接，后台「当前版本信息」页版权声明保留；`git log -- apps/playedu` 仅 4 个本地构建配置文件被改 | ✅ |
| 对 `apps/playedu` 每处改动写入修改备注 | 4 个改动文件均已加 `MODIFIED` 备注：3 个 `pnpm-workspace.yaml`（`# MODIFIED: v0.0.2 本地直跑...`）与 `vite.local.config.ts`（`// MODIFIED: v0.0.2 本地快速构建配置...`） | ✅ 本轮补齐 |
| `apps/livekit/NOTICE` 保留 | `apps/livekit/NOTICE`（553 字节）存在 | ✅ |
| kkFileView 未启用 CAD 预览（或已购授权） | 4.1.0 默认 `cad.conversionmodule=1` 会调用 aspose-cad；本轮在 compose 与 `.env.example` 新增 `KK_PROHIBIT`，默认含全部 CAD 扩展名（`dwg,dxf,dwf,iges,igs,dwt,dng,ifc,dwfx,stl,cf2,plt`，保留默认 `exe,dll,dat`）；kkFileView `DownloadUtils.downLoad` 会先调用 `KkFileUtils.isAllowedUpload` 按 `prohibit` 扩展名拦截，在线预览拿不到文件；`prod.conf.template` 的 `preview` 子域也由同一 kkFileView 服务处理 | ✅ 本轮默认禁用 |
| 所有上游仓库 LICENSE 随源码保留 | `apps/{playedu,surveyking,kkfileview,srs,livekit,ragflow,ruoyi-vue-pro}/LICENSE` 全部存在 | ✅ |
| 对外产品未移除 SurveyKing / PlayEdu 版权与许可声明 | 工作台只代理上游页面，不修改上游前端；PlayEdu 页脚 / 后台许可页保留，SurveyKing `index.html` 保留 `SurveyKing` / 卷王问卷考试系统标题与版权页 | ✅ |
| `apps/ai-engine/LICENSE` 与 `NOTICE` 保留 SciFlow 来源说明 | `apps/ai-engine/LICENSE` 与 `NOTICE` 存在，`NOTICE` 写明原 SciFlow（MIT，`Copyright (c) 2026 SciFlow Contributors`）来源与重写范围 | ✅ |
| 前端 vendor LICENSE 与两份 package-lock 随仓库保留 | `integration/web/vendor/{marked.LICENSE,DOMPurify.LICENSE,dayjs.LICENSE,eventsource-parser/LICENSE}` 与 `integration/server/package-lock.json`、`apps/ai-engine/package-lock.json` 均在仓库 | ✅ |

## 3. 本轮改动

- `apps/playedu/*/pnpm-workspace.yaml`、`apps/playedu/playedu-pc/vite.local.config.ts`：补 `MODIFIED` 备注（仅注释，不改变构建行为）。
- `deploy/docker-compose.yml`：`kkfileview.environment` 新增 `KK_PROHIBIT: ${KKFILEVIEW_PROHIBIT:-exe,dll,dat,dwg,dxf,dwf,iges,igs,dwt,dng,ifc,dwfx,stl,cf2,plt}`。
- `deploy/.env.example`：新增 `KKFILEVIEW_PROHIBIT=` 默认值及合规注释；已购 aspose-cad 授权才可移除 CAD 扩展名。
- `scripts/verify-docker-deploy.py`：
  - 断言 compose 中 kkFileView 的 `KK_PROHIBIT` 包含全部 12 个 CAD 扩展名；
  - 断言 `.env.example` 含 `KKFILEVIEW_PROHIBIT`；
  - Docker 运行时预检改为带 `--env-file deploy/.env.example --profile core --profile live --profile tls` 运行 `docker compose config -q`，不再因缺少必填 `INTEGRATION_SESSION_SECRET` / `MYSQL_ROOT_PASSWORD` 失败。
- 版本号：`integration/server/package.json`、`integration/server/package-lock.json`、`apps/ai-engine/package.json`、`apps/ai-engine/package-lock.json`、`apps/ai-engine/src/server.js`、`apps/ai-engine/test/engine.test.js` 统一 `0.1.4`。
- 文档：`docs/licenses.md` 8 项改为 `[x]` 并注明 CAD 禁用实现；README 新增 v0.1.4 路线图条目并更新剩余部署项说明；`docs/runbook.md`、`docs/architecture.md`、`integration/README.md` 同步。

## 4. Docker 运行时实测进展与边界

本机便携安装 Docker `29.10.2` 静态包 + Compose `v5.8.1` 并实测：

- 首次默认启动：`iptables v1.8.7 (legacy): can't initialize iptables table 'nat': Permission denied`，守护进程退出（当前沙箱缺少 `CAP_NET_ADMIN`）。
- 改用 `--iptables=false --ip6tables=false --bridge=none --ip-forward=false`：守护进程可启动并输出 `API listen on /home/user/.local/docker/docker.sock`（`storage-driver=overlayfs`）。
- `overlayfs` 容器挂载报 `mount source: "overlay" ... invalid argument`；改用 daemon.json `{"features":{"containerd-snapshotter":false},"storage-driver":"vfs"}` 后守护进程以 `vfs` 启动，`docker info` 返回 `29.10.2 vfs`。
- 但 `docker run --network host alpine:3.20` 仍报 `failed to create default sandbox: failed to create a netlink handle: failed to enter network namespace: operation not permitted`，确认当前沙箱不允许创建 network namespace，**容器无法实际运行**。
- 只读抽查已纳管服务器：香港（`xingji`）与上海（`astra-trial-sh`）均返回 `docker: command not found`（内存 3.7–3.9G、磁盘 11–39G），未在其它生产服务器上安装或启动任何东西。

结论：**Compose 配置已在本机用真实 Docker CLI + Compose v5.8.1 通过 `--profile core --profile live --profile tls config -q`；但「部署主机运行时实测 + 真实公网域名 / HTTPS 上线」仍需一台可运行 Docker 的部署主机与已解析公网域名**，当前环境与未指定目标服务器的情况下不擅自改动生产服务器。

## 5. 验收记录

- `HOME=/home/user PATH=/home/user/.local/docker/bin:$PATH docker compose -f deploy/docker-compose.yml --env-file deploy/.env.example --profile core --profile live --profile tls config -q` → 通过（exit 0）。
- `python3 scripts/verify-docker-deploy.py`（含 Docker CLI）→ 全部静态预检通过，含 CAD 禁用断言与 `docker compose config -q 通过`。
- `apps/ai-engine` 单测 `node --test` → 12 / 12 通过（版本对齐 `0.1.4`）。
- `node --check integration/server/src/index.js` → 通过。
- 本轮未改数据库结构 / 业务接口；无新增运行时依赖。`KKFILEVIEW_PROHIBIT` 为可选环境变量（默认值已合规）。
