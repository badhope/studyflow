# StudyFlow v1.6.2 线上缺陷热修验收记录

日期：2027-01-01（Asia/Shanghai）

## 1. 问题与根因

- 生产 integration 日志（72 小时）出现 2 次：`[hub] memory snapshot failed: crypto.createHash is not a function`。
- 定位：v1.6.0 路由拆分时 `ai-routes.js`、`notify-routes.js`、`wrongbook-routes.js` 漏掉 `require('crypto')`。Node 22 容器里 CommonJS 模块的 `crypto` 全局是 Web Crypto，`globalThis.crypto.createHash` 为 `undefined`；`node -e` 的旧式全局表现与文件运行不一致，因此此前用 `node -e` 未暴露。
- 影响面：学习记忆快照静默失败（接口仍 200 但日志报错）；`/api/push/subscribe`、`/api/push/unsubscribe` 会直接失败；错题本相关哈希/随机数同样有风险。v1.6.1 单测、冒烟、页面巡检均未点中这些路径，属于真实漏检。

## 2. 修复内容

- `integration/server/src/ai-routes.js`、`notify-routes.js`、`wrongbook-routes.js` 顶部统一补 `const crypto = require('crypto');`。
- `eslint.config.mjs`：server 与 ai-engine 的 Node globals 覆盖为 `crypto: 'off'`，让 ESLint `no-undef` 能捕获未显式 require 的 `crypto`；用临时文件验证：`crypto.createHash` 触发 `'crypto' is not defined no-undef`，退出码 1。
- 新增 `integration/server/test/v1.6.2.test.js`：全量扫描 server 源码中 `crypto.(createHash|randomBytes|randomInt|createHmac|constants)` 用法并强制显式 require；锁定三个模块与 ESLint 配置；锁定 1.6.2 全链路版本与 Android 1602。
- 版本全链路 1.6.2：integration / ai-engine package 与 lock、`ENGINE_VERSION`、知识追踪/学习记忆/掌握路径版本字段、SW `studyflow-v1.6.2-1`、巡检脚本默认 1.6.2。
- Android 1.6.2 / versionCode 1602 同签名重建：APK 25086 bytes，sha256 `b684d1d5a240ce1b4b4ba014bad1a61e83b628ca669e06ab73345fe172b42a45`；签名证书 SHA-256 `7b01c2ccd368bbba68d886ca30483bc946322359e770c08c5c08cd452fcfe674`（与 1.2.0 起一致，可直接覆盖安装）。

## 3. 本地验证

| 项目 | 结果 |
| --- | --- |
| integration 测试 | 82/82 通过（含新增 v1.6.2 3 项） |
| AI 引擎测试 | 12/12 通过 |
| `bash scripts/ci-studyflow.sh` | 通过（ESLint + 测试） |
| ESLint 拦截验证 | 未 require 的 `crypto` 报 `no-undef` 退出 1 |
| 扫描全仓 crypto 用法 | 所有使用 crypto 哈希/随机数的 server 源码均显式 require |

## 4. 生产部署与真实验收

- 部署前备份：`/opt/studyflow/backups/playedu-20270101-003903.sql.gz.enc`（57040 bytes）。
- 回滚镜像：`studyflow-integration:v161-backup`、`studyflow-ai:v161-backup`；新镜像 `studyflow-integration:0.2.2`、`studyflow-ai:0.2.2`，`.env` 已切到 0.2.2 并重建容器。
- 生产 `/api/health`：`ok=true, version=1.6.2, schemaVersion=3`。
- 生产 `/api/app/version`：web 1.6.2；android 1.6.2 / 1602 / 25086 bytes / sha256 `b684d1d5...`。
- 实际执行脚本已同步：`/opt/studyflow/scripts/studyflow-healthcheck.sh` 更新为 1.6.2，运行结果 `fail=0 disk=43% latest_backup=/opt/studyflow/backups/playedu-20270101-003903.sql.gz.enc`。
- 真实接口验收（学员 `student01`）：
  - `POST /api/auth/login` → 200；
  - `GET /api/assistant/memory?refresh=1` → 200，返回 memory；数据库 `integration_memory_snapshot` 有 2 条记录，含本次快照；
  - `GET /api/push/status` → 200，初始 `subscribed=0`；
  - `POST /api/push/subscribe`（临时 HTTPS endpoint 测试值）→ 200 `{ok:true, subscribed:1}`；
  - `POST /api/push/unsubscribe` → 200 `{ok:true, subscribed:0}`；数据库 `integration_push_subscription` 计数回到 0，无测试残留；
  - 部署后日志过滤 error/exception/failed/warn 为空，原 `memory snapshot failed` 未再出现。
- 页面真实巡检：
  - 全站主要路由 28 个（学员桌面 13、学员手机 7、教师 8）全部 PASS，0 pageerror / console error / 5xx / 横向溢出；
  - 班级页主/子页签全量点击 59 次（学员桌面 18、学员手机 18、教师 23），全部 PASS，0 页面错误、0 5xx、0 横向溢出；覆盖隐藏在每个主 tab 下的全部子 tab（此前脚本只点了可见项）。
- 生产同步：本地仓库 docs V161/v161 与本次 V162/v162、README、代码、APK 均已同步到 `/opt/studyflow/repo`。

## 5. 边界说明

- 本次为服务端补丁，未改任何业务页面或交互；Android 壳层仅同步版本号。
- iOS 仍为增强 PWA（Linux 环境无 Xcode，不产 IPA）；Android 通知仍为 15 分钟 `AlarmManager` 轮询；企业微信通道未配置 `WECHAT_WORK_WEBHOOK_URL`；GitHub Actions 登录态 e2e 需 secrets 才覆盖登录后页面。
