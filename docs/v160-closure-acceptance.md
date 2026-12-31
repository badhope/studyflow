# StudyFlow v1.6.0 收尾清零验收记录

- 验收日期：2026-12-31
- 线上地址：https://study.badhope.top
- 代码基线：v1.5.0 `216a8c56` 之后的 v1.6.0（schema 仍为 3）
- 结论：v1.5.0 验收文档留下的 8 项边界已全部收口并部署上线；单测、CI 脚本、ESLint、生产健康、12 项真实浏览器冒烟、`.xls` 导入、真实 RTMP 推流 / HLS 播放 / 回放播放均通过。能力边界（无 iOS IPA、无 FCM 推送、企业微信未配置凭据）在文末如实列出。

## 1. 收尾清单结果

| # | 遗留项 | 完成结果 |
| --- | --- | --- |
| 1 | `index.js` 9139 行未拆路由域 | 抽出 `ai-routes.js`（2253 行）、`notify-routes.js`（197 行）、`recap-routes.js`（265 行）、`wrongbook-routes.js`（941 行）；`index.js` 5535 行；拆分前后 method+path 路由集合均为 200 条；26 个模块 smoke 校验通过 |
| 2 | 旧版 BIFF8 `.xls` 未支持 | 引入 `@e965/xlsx@0.20.3`；`parseXlsObjects` 解析真实 OLE/BIFF8（文件头 `d0cf11e0`）；前端 accept 与文案同步；生产上传 1 题成功并清理 |
| 3 | 微信通知无通道 | 新增企业微信群机器人通道（`WECHAT_WORK_WEBHOOK_URL`）；状态查询、测试发送、定时提醒调度均接入；未配置安全跳过；单测覆盖跳过/成功/失败；生产当前未配置，未发真实微信消息 |
| 4 | Android APK 仍为 1.4.0、无原生通知/下载 | 构建并发布 1.6.0 同签名 APK（25086 bytes，sha256 `df0bcf1d…`）；`POST_NOTIFICATIONS`、15 分钟轮询通知、系统 DownloadManager 下载、WebView 缓存；`version.json` 已更新 |
| 5 | iOS 无 PWA 收口 | 补齐 viewport-fit、应用名、两档 touch icon、`display_override`、`launch_handler`；登录页给出 Safari“添加到主屏幕”指引；无 Xcode，不伪造 IPA |
| 6 | ESLint + Playwright 未进 CI | 新增根 `eslint.config.mjs`；`ci-studyflow.sh` 增加四模块语法检查与 ESLint；GitHub Actions 增加 `workflow_dispatch` 与 `e2e` job |
| 7 | 版本号与测试未统一 | 前后端 / AI 引擎 / 引擎子模块 / SW / 巡检脚本统一 1.6.0；新增 `v1.6.test.js` 5 项；integration 75/75、AI 12/12 |
| 8 | 直播 HLS/回放 FLV 缺生产实测 | 真实 ffmpeg 推流 → HLS 200 → Playwright `video.readyState=4`；结束推流触发 `on_dvr` → 回放 FLV 200 → 学生端弹窗播放成功；同时修正 `.env` 旧推流 IP |

## 2. 自动化测试与静态检查

- `cd integration/server && npm test`：**75/75 通过**（新增 `test/v1.6.test.js` 5 项：路由拆分、`.xls` 真实解析、微信三路径、Android 1.6.0 产物、iOS PWA + CI）。
- `apps/ai-engine npm test`：**12/12 通过**。
- `bash scripts/ci-studyflow.sh`：退出码 0（语法检查 + ESLint 0 error + 冒烟模块 26 个）。
- `python3 -m py_compile scripts/e2e-studyflow.py`：通过。
- 历史测试适配：`master-plan-v1.test.js`、`v1.1.test.js`、`v1.2.test.js`、`v1.2.1.test.js`、`v1.5.test.js` 中路由与版本断言已改为读取拆分后的模块文件。

## 3. 生产部署与健康

- 备份：`/opt/studyflow/backups/playedu-20261231-104229.sql.gz.enc`（56176 bytes）。
- 回滚镜像：`studyflow-integration:v150-backup`、`studyflow-ai:v150-backup`。
- 当前镜像：`studyflow-integration:0.2.0`、`studyflow-ai:0.2.0`；容器内依赖新增 `@e965/xlsx`。
- `/api/health`：`{"ok":true,"service":"integration-hub","version":"1.6.0","schemaVersion":"3",...}`。
- 巡检脚本：默认 `EXPECT_VERSION=1.6.0`，执行结果 `done fail=0 disk=39%`。
- `/api/app/version`：web 1.6.0；android `{version:"1.6.0", versionCode:1600, size:25086, sha256:"df0bcf1d…", downloadUrl:"/download/studyflow-android.apk"}`。
- 生产 Playwright 冒烟：**12/12 PASS**（guest / student / student-mobile / teacher；0 pageerror、0 console error、0 5xx、0 横向溢出）。

## 4. 关键实测

### 4.1 旧版 `.xls` 导入

- 生成 BIFF8 测试文件（OLE 头 `d0cf11e0`），教师 Cookie 调用 `POST /api/teacher/classes/1/questions/import`。
- 返回：`{"ok":true,"imported":1,"failed":0,"total":1,"errors":[]}`，题库新增 id 4。
- 随后 `DELETE /api/teacher/questions/4` 返回 `{"ok":true}`，复核剩余原题 id 1、2，无验收残留。

### 4.2 直播推流与 HLS 播放

- 临时直播房（id 8，标题“v1.6.0 直播播放验收（临时）”）创建成功。
- 推流排查：香港机 `astra-hk2`（187.53.95.4）的 `studyflow-srs` 运行正常，监听 `0.0.0.0:1935`、`127.0.0.1:18081`、`127.0.0.1:1985`；执行环境直连 1935 的 RTMP 握手被中间网络截断，改用 SSH 本地端口转发到 SRS 后推流成功。
- HLS：`curl` 返回 200（111 bytes 主播放列表，指向带 `hls_ctx` 的变体地址）；FLV 返回 200，文件头 `FLV`。
- 公开直播页 Playwright（桌面 1280×900）：`readyState=4`、`currentTime=8.01s`、`videoWidth×videoHeight=640×360`、`paused=false`，无 console error、无 5xx。
- 截图：`docs/screenshots/v160/live-playback.png`。

### 4.3 回放录制与播放

- 推流结束（SIGINT）后 SRS `on_dvr` 回调写入 `integration_live_recording`：room 8、FLV 回放地址 `https://srs.study.badhope.top/record/live/<streamKey>/2026/31/10.46.43.771.flv`。
- 回放文件 `curl` 返回 200（Range 请求 831611 bytes），文件头 `FLV`。
- 学生端 `student01` 登录 → 班级 1 → 直播课堂 → 点击“观看回放”：弹窗 `#replay-video` 播放成功，`readyState=4`、`currentTime=0.73s`、`duration=30.74s`、`videoWidth×videoHeight=640×360`、`paused=false`，无 5xx。
- 截图：`docs/screenshots/v160/live-replay.png`（另存 `login-desktop.png`、`login-mobile.png` 展示登录页安卓/iOS 指引）。

### 4.4 推流地址配置修复与清理

- 发现问题：生产 `/opt/studyflow/repo/deploy/.env` 的 `SRS_PUBLIC_RTMP_URL` 仍是旧 IP `rtmp://83.229.127.54:1935/live`，旧 IP 当前 SSH/服务不可达；香港入口现为 `187.53.95.4`，`srs.study.badhope.top` 已解析到该机。
- 修复为 `rtmp://srs.study.badhope.top:1935/live`，重建 integration 容器；临时建房测试 `pushUrl` 返回 `rtmp://srs.study.badhope.top:1935/live/<streamKey>`。
- 清理：临时直播房 id 8 与配置校验房 id 9 均已结束并删除；`integration_live_room`、`integration_live_recording`、互动消息/题目/回答/出勤、对应 `learn_event` 均已删除；香港 SRS 录制目录已删除；本地临时 SSH 隧道已关闭。

## 5. 新增 / 变更文件索引

- 路由拆分：`integration/server/src/index.js`、`ai-routes.js`、`notify-routes.js`、`recap-routes.js`、`wrongbook-routes.js`
- 通知：`integration/server/src/notify-channels.js`
- `.xls`：`integration/server/src/v12-routes.js`、`integration/web/v12.js`、`integration/server/package.json`、`package-lock.json`
- Android：`android/AndroidManifest.xml`、`android/build.sh`、`android/src/cn/badhope/studyflow/MainActivity.java`、`NativeNotify.java`、`integration/web/download/studyflow-android.apk`、`version.json`
- iOS PWA / 前端：`integration/web/index.html`、`manifest.webmanifest`、`sw.js`、`app.js`
- 工程化：`eslint.config.mjs`、`scripts/ci-studyflow.sh`、`scripts/smoke-modules.js`、`.github/workflows/ci.yml`、`scripts/studyflow-healthcheck.sh`
- 测试：`integration/server/test/v1.6.test.js` 及历史测试适配
- 截图：`docs/screenshots/v160/live-playback.png`、`live-replay.png`、`login-desktop.png`、`login-mobile.png`

## 6. 如实说明的边界

1. **iOS 无 IPA**：Linux 环境无 Xcode，当前是增强 PWA，需用户用 Safari“添加到主屏幕”；不是原生 iOS 安装包。
2. **Android 通知非实时推送**：采用系统 AlarmManager 约 15 分钟轮询 `/api/notifications`，不是 FCM / 厂商推送通道，存在最高约 15 分钟延迟与系统省电限制。
3. **企业微信通道未配置凭据**：代码与单测已完成，但生产未设置 `WECHAT_WORK_WEBHOOK_URL`，当前不发送微信消息；配置后生效。
4. **GitHub Actions e2e 需仓库 secrets**：工作流已加入 `e2e` job，本地等价的 Playwright 脚本已 12/12 通过；GitHub 上带登录态的 e2e 依赖配置 `SF_STUDENT_EMAIL/PASSWORD`、`SF_TEACHER_EMAIL/PASSWORD`，未配置时只验证游客页。
5. **RTMP 推流网络**：本次通过 SSH 端口转发完成真实推流验收；香港 SRS 1935 在 UFW 放行、公网监听正常，`pushUrl` 已修正为可用域名。若推流端所在网络拦截 RTMP，需要换网络或使用转发。
