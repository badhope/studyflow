# StudyFlow v1.6.1 复检修复验收记录

- 验收日期：2027-01-01
- 线上地址：https://study.badhope.top
- 基线：v1.6.0 `94fbb250`
- 结论：v1.6.0 复检发现的 6 个真实缺口已修复并上线；integration 单测 79/79、AI 引擎 12/12、CI/ESLint、生产巡检、Playwright 12/12、通知中心真实页面检查全部通过。iOS 无 IPA、Android 非 FCM 推送、企业微信未配置等既有边界保持不变。

## 1. 复检发现与修复结果

| # | 问题 | 修复 | 验证 |
| --- | --- | --- | --- |
| 1 | Android 退出登录时 Cookie 为空被跳过保存，旧会话残留并继续轮询 | `onPageFinished` / `syncSession()` 无条件保存 Cookie；`saveCookie()` 在 Cookie 清空/变更时删除已提醒标记并取消通知；401/403 自动清会话 | `v1.6.1.test.js` 源码回归；Java 编译并打包 APK |
| 2 | 重启/覆盖升级后 AlarmManager 定时被清空，通知轮询停止 | 新增 `BootReceiver` 监听 `BOOT_COMPLETED` / `MY_PACKAGE_REPLACED`；Manifest 增加 `RECEIVE_BOOT_COMPLETED` | `aapt2 dump xmltree` 确认 APK 外层 Manifest 含权限与 receiver |
| 3 | 通知去重只看第一条未读，新增同标题/第二批未读被吞；RTC 不唤醒；超时超广播预算 | 改为 Cookie + 未读总数 + 全部未读 id 的批次签名；清零时取消通知；改 `RTC_WAKEUP`；超时各 6 秒 | `v1.6.1.test.js` 断言关键逻辑 |
| 4 | 通知中心不显示企业微信群通道；只配微信时测试按钮仍禁用；toast 不区分渠道 | 增加 `#push-wechat-status` 状态行；`canTest = subscribed > 0 \|\| wxReady`；toast 按设备/微信群/两者分别提示 | 生产 Playwright 打开通知中心：真实显示“企业微信群提醒：未配置（服务端未设置 WECHAT_WORK_WEBHOOK_URL）”，无订阅且未配置时测试按钮禁用；截图 `docs/screenshots/v161/notif-center.png` |
| 5 | 微信接口 200 非 JSON / 空响应被误判成功 | 非对象 payload 返回 `ok:false`“微信接口返回格式异常” | 单测覆盖非 JSON 与 null 两条路径 |
| 6 | 生产实际巡检脚本未同步，巡检报 version mismatch | 覆盖 `/opt/studyflow/scripts/studyflow-healthcheck.sh` 为 1.6.1 版本 | 巡检 `done fail=0` |

## 2. 自动化测试

- `cd integration/server && npm test`：**79/79 通过**（新增 `test/v1.6.1.test.js` 4 项：Android 会话/开机/去重、通知中心微信通道展示、微信响应校验、版本与 SW 缓存）。
- `apps/ai-engine npm test`：**12/12 通过**。
- `bash scripts/ci-studyflow.sh`：退出码 0（语法检查 + 模块 smoke + ESLint + 单测）。

## 3. Android 1.6.1 产物

- `AndroidManifest.xml`：`versionCode=1601`、`versionName=1.6.1`，权限新增 `RECEIVE_BOOT_COMPLETED`，receiver 新增 `.BootReceiver`。
- 签名：与 1.6.0 相同，证书 SHA-256 `7b01c2ccd368bbba68d886ca30483bc946322359e770c08c5c08cd452fcfe674`，可直接覆盖安装。
- APK：`integration/web/download/studyflow-android.apk`，size **25086 bytes**，sha256 `15d15524d4449ca4701f7d6604e1dc92af8fa20ca82cb3c3065e0021d1a316b5`。
- `version.json` 已更新为 1.6.1 / 1601；`aapt2 dump badging` 返回 `versionCode='1601' versionName='1.6.1'`。
- 说明：仍是 `AlarmManager` 约 15 分钟轮询方案，不是 FCM/厂商推送；Doze/ROM 省电策略仍可能顺延触发。

## 4. 生产部署与健康

- 备份：`/opt/studyflow/backups/playedu-20270101-001921.sql.gz.enc`（56656 bytes，`/opt/studyflow/scripts/backup-studyflow.sh` 实测）。
- 回滚镜像：`studyflow-integration:v160-backup`、`studyflow-ai:v160-backup`。
- 新镜像：`studyflow-integration:0.2.1`、`studyflow-ai:0.2.1`，`.env` 已同步切换；compose 重建 integration / ai-engine 成功。
- `/api/health`：`{"ok":true,"service":"integration-hub","version":"1.6.1","schemaVersion":"3",...}`。
- `/api/app/version`：web 1.6.1；Android 1.6.1 / 1601 / size 25086 / sha256 `15d15524…`。
- Service Worker：线上 `/sw.js` 已返回 `studyflow-v1.6.1-1`。
- 巡检：`/opt/studyflow/scripts/studyflow-healthcheck.sh` 返回 `done fail=0 disk=39% latest_backup=/opt/studyflow/backups/playedu-20270101-001921.sql.gz.enc`。

## 5. 真实浏览器与页面检查

- 生产 Playwright 冒烟：**12/12 PASS**（guest / student / student-mobile / teacher，0 pageerror、0 console error、0 5xx、0 横向溢出）。
- 通知中心专项：`student01` 真实登录 → 打开通知中心 → `#push-wechat-status` 文案为“企业微信群提醒：未配置（服务端未设置 WECHAT_WORK_WEBHOOK_URL）”，测试按钮在未订阅且未配微信时禁用，无 console error / 5xx；截图 `docs/screenshots/v161/notif-center.png`。

## 6. 变更文件

- Android：`android/AndroidManifest.xml`、`android/build.sh`、`android/src/cn/badhope/studyflow/MainActivity.java`、`NativeNotify.java`、新增 `BootReceiver.java`
- Web：`integration/web/app.js`、`integration/web/sw.js`、`integration/web/download/studyflow-android.apk`、`integration/web/download/version.json`
- Server：`integration/server/src/notify-channels.js`、`knowledge-tracing.js`、`learner-memory.js`、`mastery-path.js`、`integration/server/package.json` / `package-lock.json`、新增 `integration/server/test/v1.6.1.test.js`
- AI 引擎：`apps/ai-engine/package.json` / `package-lock.json`、`src/server.js`、测试版本断言
- 脚本/文档：`scripts/studyflow-healthcheck.sh`、`docs/V161-REVIEW-FIX-PLAN.md`、`docs/v161-review-fix-acceptance.md`、`docs/screenshots/v161/notif-center.png`、`README.md`
