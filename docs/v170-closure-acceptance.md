# v1.7.0 收尾验收记录（2027-01-02）

> 对应计划：`docs/V170-CLOSURE-PLAN.md`；对标矩阵：`docs/V170-BENCHMARK-MATRIX.md`；移动端说明：`docs/IOS-ANDROID-PUSH.md`。
> 结论：**v1.7.0 已完成部署与三端同步，4 类收尾项中代码/验证可闭环的部分全部做完；外部凭据（企业微信 webhook）、真机与 24 小时满周期稳定性属于如实保留的边界，不伪造完成。**

## 1. 版本与发布

| 项 | 值 |
|---|---|
| 版本 | 1.7.0（Android versionCode 1700） |
| 生产 | <https://study.badhope.top>，`/api/health` 返回 `1.7.0 / schemaVersion 3` |
| 镜像 | `studyflow-integration:0.2.4`、`studyflow-ai:0.2.4` |
| 回滚 | `studyflow-integration:v163-backup`、`studyflow-ai:v163-backup`（上一版 0.2.3） |
| 备份 | `/opt/studyflow/backups/playedu-20270102-065744.sql.gz.enc`（58320 bytes） |
| APK | `integration/web/download/studyflow-android.apk`，25086 bytes，sha256 `98e1e392b845d80e605938ee5adcc9984f1ae83bbfb020a3c2500f2392c1e80d` |
| 签名证书 SHA-256 | `7b01c2ccd368bbba68d886ca30483bc946322359e770c08c5c08cd452fcfe674`（与线上历史版本一致，可覆盖安装） |
| 巡检 | `studyflow-healthcheck.sh`：`fail=0 disk=48%`，最新备份识别正常 |
| 生产日志 | 部署/验收后 10 分钟 integration 与 ai-engine 无 error/exception/failed/warn |

发布备注：首次远程 `docker compose build && up` 的 SSH 会话在构建完成后断开；镜像 0.2.4 已生成，随后单独执行 `up -d --no-deps --force-recreate integration ai-engine` 成功，容器已切换到 0.2.4 并通过健康检查。

## 2. 四项收尾结果

### ① Android 原生推送与 iOS

- **Android**：新增 `NotifyService`（dataSync 前台服务，登录且有 Cookie 时启动，20 秒轮询 `/api/notifications`），保留 `AlarmManager` 15 分钟兜底；退出登录/401/403 清 Cookie 并停止服务；`BootReceiver` 重启/覆盖升级恢复；Android 15 `onTimeout` 到达 6 小时后主动停止，退回 15 分钟轮询。
- **Manifest/构建**：`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_DATA_SYNC`、`NotifyService(foregroundServiceType=dataSync)` 均进入 APK（aapt2 xmltree 校验）；1.7.0/1700 同签名构建成功。
- **iOS**：无原生 IPA（Linux 无 Xcode）；PWA `app.js` 新增 iOS/主屏幕检测（`iosNeedsInstall`）：未添加到主屏幕时显示「Safari 分享 → 添加到主屏幕」指引并禁用订阅按钮；主屏幕打开时按 iOS 16.4+ Web Push 流程订阅，`sw.js` push/click 保留。
- **真机边界**：本环境无 Android/iOS 真机，未做真机通知弹出验证；已做编译、签名、清单、代码与单测校验，iOS 用移动 UA 在 Chromium 验证了提示分支。
- 详细说明：`docs/IOS-ANDROID-PUSH.md`。

### ② 真实业务验证 / 压测 / 稳定性

**业务全流程 E2E**（`scripts/e2e-business-studyflow.py`，生产真实写入后清理）：

- 临时班级 id=3、临时学员 uid=8，全部 8 个步骤 PASS：
  1. 公告发布 → 学员班级接口可见 → 已读接口 200
  2. 随堂测验创建 → 学员可见 → 第一次 100 分、第二次 0 分 → GET 复盘返回最高分 100 且 `myAnswers=[1,1]`、`review=true` → 教师逐题分析 200
  3. 作业创建 → 学员提交 → 教师批改 95 → 学员详情 `my.score=95`
  4. 投票创建 → 学员投票 → `totalVotes=1`
  5. 讨论创建 → 学员回复+点赞 → 详情可见回复
  6. 签到码发起 → 学员签到 → 教师班级详情记录出现该学员
  7. 自动分组 → 1 组
  8. 考试创建（SurveyKing）→ 学员开始/交卷 → 教师详情看到提交 → CSV 导出 200（含学员姓名）→ 学员 overview 200
- **清理**：考试先 `/reset` 再 `DELETE` 返回 `engineSynced=True`（SurveyKing 项目同步删除）；SQL 清理班级/学员/业务行；复核 `integration_class(id=3)=0`、`users(id=8)=0`、`integration_audit_log LIKE '%952234d2%'=0`、`integration_exam/quiz(class_id=3)=0`。首次试跑遗留的 class 2 / uid 7 也已清理并复核为 0。

**浏览器 UI 验收**（Playwright，生产）：

- 学员桌面 6 页：`#/student`、班级 `sec=quiz/homework/exam`、`tab=checkin&sec=records`、`tab=interact&sec=notice` → 全部 PASS（0 console error、0 5xx、overflow=0）。
- 教师桌面 6 页：`#/teacher`、班级页、`sec=quiz/homework/exam`、`members` → 全部 PASS。
- 学员手机 390×844 3 页：`#/student`、班级 `sec=quiz/homework` → 全部 PASS（截图 `docs/screenshots/v170/student-class-mobile.png`）。
- 通知中心桌面：真实显示浏览器权限状态与「企业微信群提醒：未配置」；截图 `docs/screenshots/v170/notif-desktop.png`。
- iOS Safari 移动 UA（非主屏幕）：显示“先添加到主屏幕”指引且开启按钮 disabled；截图 `docs/screenshots/v170/ios-push-guide-mobile.png`。

**压测**（16 并发 × 30 秒，混合公开健康 + 学员/教师登录态读取接口）：

- 总请求 1285，全部 HTTP 200，错误 0，RPS 36.9，p50 282.6 ms，p95 534.9 ms，p99 1299.5 ms，max 2400.4 ms。
- 资源：integration 106.3→135.9 MiB，mysql 145.8→158.7 MiB，ai-engine 21.64→21.68 MiB；CPU 接近空闲。
- 延迟包含本机到香港节点的公网链路，服务器 CPU 不是瓶颈。

**稳定性**：

- 连续 180 秒、每 10 秒采样 4 个接口（health / student overview / teacher classes / notifications）：18 轮 × 4 = 72 次调用全部 200，0 失败；单轮最慢 1583 ms（公网延迟为主）。
- 24 小时线上巡检脚本 `scripts/soak-studyflow.sh` 已在生产启动：`nohup ... SOAK_HOURS=24 SOAK_INTERVAL=30 STUDYFLOW_EXPECT_VERSION=1.7.0`，日志 `/opt/studyflow/soak-v170.log`；验收时已运行 10 轮全部 ok、0 fail。**24 小时尚未满周期，不宣称 24h 已完成**，后续可 `ssh root@103.116.247.174 'tail -f /opt/studyflow/soak-v170.log'` 查看。

### ③ 企业微信 webhook 与 GitHub Actions 登录态 e2e

- **GitHub Actions**：已设置 `SF_STUDENT_EMAIL`、`SF_STUDENT_PASSWORD`、`SF_TEACHER_EMAIL`、`SF_TEACHER_PASSWORD` 4 个 secrets。run `53264180761`（commit `b2bcfeb8`）两个 job 全绿：
  - `test`：`npm ci` + 语法/ESLint + 91 项单元测试（50s）。
  - `e2e`：Playwright 登录态 12 个页面全部 PASS（guest、学员桌面 5、学员手机 2、教师桌面 4；1m24s）。
- **lockfile 修复**：`integration/server/package-lock.json` 恢复真实存在的 `busboy 1.6.0`、`type-is 1.6.18`、`big-integer 1.6.52`；本地复制 `package.json/lock` 执行 `npm ci --ignore-scripts` 成功（557 packages）；新增 `lockfile-integrity.test.js` 防回归。
- **企业微信通道**：`notify-channels.js` 使用真实 HTTP 请求；新增本地模拟群机器人端点的测试，验证 POST、`msgtype=markdown`、标题/正文/链接与 `errcode=0`。生产 `WECHAT_WORK_WEBHOOK_URL` 仍未配置（无用户自有企业微信群机器人 URL），通知中心如实显示“未配置”，没有伪造“已配置”；`/api/push/status`、`/api/push/test` 逻辑保留。

### ④ 竞品逐功能对标矩阵

- 产出 `docs/V170-BENCHMARK-MATRIX.md`：对照超星学习通、雨课堂、云班课、Moodle 的 26 个功能域，逐项标注领先/持平/部分/缺口与 StudyFlow 代码证据，并附 15 条官方公开来源。
- 核心结论：教学主流程持平；AI 学情/知识追踪/错题本/代码题/开源可控领先；内容生态、多租户组织、PPT/微信插件、弹幕/红包、厂商推送、原生 iOS、SCORM/xAPI/LTI、插件市场、全离线 App、人脸监考、经验值/勋章、多语言无障碍存在明确缺口。
- 因此：**可按“开发阶段收尾完成、可交付上线”结项，但不能宣称“产品能力全面超越四家”**；矩阵已给出 P0/P1 后续优先级。

## 3. 自动化与回归

- `bash scripts/ci-studyflow.sh`：语法检查、ESLint、smoke 模块检查、integration 单元测试 91/91 通过。
- `apps/ai-engine npm test`：12/12 通过。
- GitHub Actions `53264180761`：test + e2e 均成功（带登录态 secrets）。
- 版本链路测试覆盖 package/lock/SW 缓存 `studyflow-v1.7.0-1`/healthcheck 1.7.0/Android 1700/NotifyService/iOS 指引/企业微信本地 HTTP。
