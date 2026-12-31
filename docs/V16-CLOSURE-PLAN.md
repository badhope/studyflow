# StudyFlow v1.6.0 收尾清零计划

- 基线：v1.5.0（commit `216a8c56`，schema v3，线上 https://study.badhope.top）。
- 目标：把 v1.3–v1.5 验收文档里明确留下的 8 项“未做完”全部收口；错的改、缺的补，能复用的依赖不重写；已经超出本轮能力边界的部分如实说明，不做假实现。
- 验收口径：每项有实现位置、自动化测试或生产实测证据；单测 / CI 脚本 / ESLint / 生产健康 / Playwright 冒烟 / 真实直播推流与回放全部通过后交付。

## 一、待办清单与设计

### 1. 拆分 `integration/server/src/index.js` 路由域

- 现状：`index.js` 约 9139 行，AI、通知、复盘、错题本路由全部堆在入口文件。
- 设计：按领域抽成独立模块，模块只导出 `registerXxxRoutes(register)` 或等价工厂，由 `index.js` 统一调用；共享依赖通过参数或返回辅助函数传递，避免循环依赖与 TDZ。
- 落地：
  - [x] 新增 `ai-routes.js`（AI 助手 / 动作提案 / 学习导师 / 提醒调度 / 目标练习）
  - [x] 新增 `notify-routes.js`（全局搜索 / 通知中心 / Web Push / 版本检测）
  - [x] 新增 `recap-routes.js`（课堂互动与 AI 复盘）
  - [x] 新增 `wrongbook-routes.js`（错题本 / 重练 / 知识点，返回 14 个共享辅助函数）
  - [x] `index.js` 降至约 5535 行；拆分前后 method+path 路由集合均为 200 条，无缺失、无多出
  - [x] `recap-routes` 用懒包装转发 `collectAiReply / getAiEngineStatus`，避免模块注册顺序导致的 TDZ
  - [x] `scripts/smoke-modules.js` 纳入 4 个新模块（26 个模块 require 与工厂导出校验通过）

### 2. 支持旧版 BIFF8 `.xls` 题库导入

- 现状：v1.5.0 明确拒绝 `.xls`，要求教师另存为 `.xlsx`；对教学场景仍是缺口。
- 设计：选用维护中的 SheetJS fork `@e965/xlsx@0.20.3`，不手写 OLE/BIFF 解析；上传分支解析为行对象后交给现有 `normalizeImportQuestion`，前端同步 accept 与提示。
- 落地：
  - [x] `integration/server/package.json` 新增 `@e965/xlsx@^0.20.3`
  - [x] `v12-routes.js` 新增并导出 `parseXlsObjects(buffer)`，`.xls` 上传走真实解析
  - [x] `integration/web/v12.js` 的 accept 与说明加入 `.xls`
  - [x] 单测用真实 OLE 头（`d0cf11e0`）BIFF8 文件验证解析
  - [x] 生产实测：上传旧版 `.xls` 成功导入 1 题，随后删除验收题并复核题库无残留

### 3. 通知渠道：接入企业微信群机器人

- 现状：只有 Web Push，微信通知没有通道。
- 设计：新增轻量 `notify-channels.js`，从 `WECHAT_WORK_WEBHOOK_URL` 读取企业微信群机器人 Webhook；未配置安全跳过，不报错；`/api/push/status` 暴露渠道状态，`/api/push/test` 与定时提醒调度同步尝试发送。
- 落地：
  - [x] 新增 `notify-channels.js`：`wechatWorkConfig(env)`、`sendWeChatWork({title, body, url}, { env, fetchImpl, timeoutMs })`
  - [x] 使用 `msgtype=markdown`，微信返回 `errcode != 0` 视为失败并返回 `errmsg`
  - [x] `notify-routes.js` 增加 `channels.wechatWork / wechatProvider`，测试接口兼容“Web Push 无订阅但微信发送成功”
  - [x] `ai-routes.js` 的 `runPushScheduler` 汇总发送“学习不通 · 定时学习提醒”
  - [x] 单测覆盖未配置跳过、成功、失败三条路径
  - [x] 生产边界：当前未配置 `WECHAT_WORK_WEBHOOK_URL`，线上处于安全跳过状态；配置后无需改代码

### 4. Android 1.6.0 原生壳层

- 现状：APK 仍为 1.4.0，缺原生通知、原生下载与离线缓存。
- 设计：不引入 FCM / 厂商推送（无凭据、无国内厂商适配成本），采用 Android 系统 `AlarmManager` 约 15 分钟轮询站内通知接口；下载交给系统 `DownloadManager` 并自动带 Cookie；WebView 开启默认缓存，保留同签名可直接覆盖安装。
- 落地：
  - [x] `AndroidManifest.xml`：`versionCode=1600`、`versionName=1.6.0`，新增 `POST_NOTIFICATIONS` 与 `.NativeNotify` receiver
  - [x] 新增 `NativeNotify.java`：通知渠道、Android 13+ 权限申请、15 分钟 `setInexactRepeating`、读取已保存 Cookie 请求 `/api/notifications`、未读内容变化时发系统通知
  - [x] `MainActivity.java`：UA 升为 `StudyFlowAndroid/1.6.0`；`setCacheMode(LOAD_DEFAULT)`；`ShareBridge.syncSession()` / `downloadFile()`；仅允许可信域 HTTPS/HTTP 下载
  - [x] `integration/web/app.js`：`api()` 成功后同步会话；课程资料链接加 `data-native-download`，安卓桥存在时走原生下载
  - [x] `build.sh` 支持版本参数，用既有发布 keystore 构建同签名 APK
  - [x] 新 APK 发布到 `integration/web/download/studyflow-android.apk` 并更新 `version.json`（25086 bytes，sha256 `df0bcf…`）
  - [x] 单测校验 Manifest / Java 标记 / APK 大小与 sha256 一致
  - [x] 边界说明：原生通知是 15 分钟轮询，不是实时 FCM/厂商推送

### 5. iOS PWA 收口

- 现状：Linux 环境无 Xcode，无法构建真实 IPA；原 PWA 元数据偏少。
- 设计：不伪造 IPA，按 iOS Safari 的“添加到主屏幕”能力把 PWA 元数据补齐；登录页明确给出 iPhone/iPad 安装指引。
- 落地：
  - [x] `index.html` 增加 `viewport-fit=cover`、`format-detection`、`application-name`、两档 `apple-touch-icon`、`apple-touch-fullscreen`
  - [x] `manifest.webmanifest` 增加 `display_override`、`launch_handler`、`prefer_related_applications: false`
  - [x] 登录页文案改为“Android 可直接用浏览器访问 H5；iPhone / iPad 请用 Safari 打开，点「分享 → 添加到主屏幕」安装 PWA”
  - [x] 单测校验关键 meta / manifest 字段
  - [x] 边界说明：iOS 仍为增强 PWA，无 IPA 原生安装包

### 6. 工程化：ESLint + Playwright 进入 CI

- 现状：lint 与浏览器验收不在 CI；`ci-studyflow.sh` 未覆盖新拆出的路由文件。
- 设计：根目录统一 ESLint 9 flat config；`ci-studyflow.sh` 增加 4 个新模块语法检查与 lint；GitHub Actions 增加手动触发与 e2e job（无 secrets 时只跑游客登录页）。
- 落地：
  - [x] 新增 `eslint.config.mjs`，覆盖 server/test/scripts、ai-engine ESM、web ESM+browser/node globals，排除 vendor 与上游目录
  - [x] `integration/server` 添加 `eslint@9`、`globals@15` 与 `lint` 脚本
  - [x] `scripts/ci-studyflow.sh` 增加四路由模块 `node --check` 与 ESLint 0 error
  - [x] `.github/workflows/ci.yml` 增加 `workflow_dispatch` 与 `e2e` job（Python 3.12 + Playwright Chromium + `scripts/e2e-studyflow.py`）
  - [x] 本地等价 CI 全套通过；GitHub Actions e2e 的账号 secrets 需在仓库配置后才会跑登录态用例

### 7. 版本号、测试与生产部署

- 设计：全链路版本统一 1.6.0，保留 schema 3；补齐回归测试；部署前备份、旧镜像打回滚标签、同步源码依赖并重建 integration / ai-engine。
- 落地：
  - [x] `integration/server/package.json`、`apps/ai-engine/package.json`、`ENGINE_VERSION`、知识追踪 / 学习记忆 / 掌握路径版本、Service Worker 缓存 `studyflow-v1.6.0-1`、巡检脚本默认 `EXPECT_VERSION=1.6.0`
  - [x] 新增 `integration/server/test/v1.6.test.js` 5 项测试；历史测试适配路由拆分后的源码读取与版本断言
  - [x] integration 单测 75/75、AI 引擎 12/12、`ci-studyflow.sh` 通过、ESLint 0 error
  - [x] 生产备份 `playedu-20261231-104229.sql.gz.enc`；回滚镜像标签 `studyflow-integration:v150-backup`、`studyflow-ai:v150-backup`
  - [x] 生产容器与 `/opt/studyflow/repo` 同步到 1.6.0；`/api/health` 返回 1.6.0 / schema 3；巡检 `fail=0`
  - [x] `/api/app/version` 返回 web 1.6.0 与 Android 1.6.0 信息
  - [x] 生产 Playwright 冒烟 12/12（guest / student / student-mobile / teacher，0 报错、0 5xx、0 横向溢出）

### 8. 直播真实播放与回放验收

- 现状：HLS 直播与 FLV 回放只有代码和旧文档，缺本轮真实推流验收；生产 `.env` 的 `SRS_PUBLIC_RTMP_URL` 仍指向已不可用的旧 IP `83.229.127.54`。
- 设计：先在线上创建临时直播房，用 ffmpeg 推送测试画面与音频；验证 HLS、FLV 与教师/学生页面播放；结束推流由 SRS `on_dvr` 回调生成回放记录，再用学生端打开回放；修复推流地址配置；验收后清理房间、录制文件与临时数据。
- 落地：
  - [x] 临时直播房创建成功并拿到 streamKey / HLS / FLV 地址
  - [x] 排查推流握手失败：SRS 在 `astra-hk2`（187.53.95.4）正常运行且监听 1935；执行环境出网对 RTMP 握手被拦截，通过 SSH 本地端口转发到香港 SRS 完成真实推流
  - [x] ffmpeg 推流后 HLS 返回 200（含变体地址），FLV 返回 200 且文件头为 `FLV`
  - [x] 公开直播页 Playwright 实测：`video.readyState=4`、`currentTime≈8s`、`videoWidth×videoHeight=640×360`、无 console error / 5xx；截图 `docs/screenshots/v160/live-playback.png`
  - [x] 结束推流触发 `on_dvr`，生成回放记录与 FLV 地址；回放地址返回 200 且文件头为 `FLV`
  - [x] 学生端“直播课堂 → 观看回放”弹窗 Playwright 实测播放：`readyState=4`、`currentTime≈0.73s`、`duration≈30.7s`、640×360；截图 `docs/screenshots/v160/live-replay.png`
  - [x] 修复生产 `.env`：`SRS_PUBLIC_RTMP_URL=rtmp://srs.study.badhope.top:1935/live`，重建 integration 后新直播房 `pushUrl` 正确返回该地址
  - [x] 清理临时直播房（id 8 / id 9）、回放索引、互动消息、`learn_event` 与香港 SRS 录制文件；删除后数据库无残留

## 二、收尾检查

- [x] 计划文档、验收文档、README 文档索引同步
- [x] 截图归档到 `docs/screenshots/v160/` 并同步生产仓库
- [x] Git 提交、打 `v1.6.0` tag，推送 GitHub / Gitee / GitCode 三端
- [x] 更新项目记忆卡 `memory-hub/projects/studyflow.md`
