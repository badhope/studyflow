# v1.1.0 总计划书收官验收（2026-12-30）

## 1. 范围

在 v1.0.0（`230dedd9`）基础上完成 `docs/MASTER-PLAN.md` 全部剩余项：**A5、D3、D4、E4、F1、G2、H4**，把第 3–7 节残留的 `[~] / [ ]` 全部清零，发布 `1.1.0`。

## 2. 交付内容

| 轨道 | 完成内容 | 关键文件 / 接口 |
| --- | --- | --- |
| A5 网络层配置器与显存预算 | 纯前端 estimator：图像 `[B,C,H,W]` / 序列 `[B,T,D]` / 向量 `[B,F]` 输入，卷积 / 全连接 / 注意力层增删排序，逐层形状、参数量、FLOPs、激活缓存、权重 / 梯度 / AMP 主权重 / 优化器状态、余量、8–80GB 适配与爆显存建议；2D 占比条与逐层推导 | `integration/web/arch-estimator.js`、`dl-toolbox.js` 工具 04 |
| D3 沙箱强隔离 | `unshare -U`（uid 1 → 外层 nobody）+ `unshare -n -p -f -i -u`（net/pid/ipc/uts）+ `setpriv --no-new-privs` + `prlimit`（AS/CPU/FSIZE/NOFILE/CORE/NPROC=32）；总时长 30s；C/C++ 编译缓存（120 项 / 64MB）；`CODE_SANDBOX_REQUIRE_ISOLATION=1` 无隔离即拒绝；安全检查脚本（不执行真实 fork 炸弹，读取 RLIMIT 验证） | `integration/server/src/code-sandbox.js`、`scripts/sandbox-security-check.js`、compose `security_opt: seccomp:unconfined` |
| D4 随堂测验题序乱序 | 按 `quizId + userId + attemptNo` 确定性 Fisher-Yates；教师开关默认关；刷新稳定；提交按原题下标回填判分 | `integration/server/src/quiz-order.js`、`integration_quiz.shuffle_questions` |
| E4 签到防代签 | 手势挑战 25s 时间窗（`GESTURE_WINDOW_SEC`）一次性 token（sha256 存库、原子 used_at 消费、<450ms 过快拒绝）；定位超范围写入 `signin_location_reject` 并返回 400 异常距离提示；教师随机点序；提醒联动 Web Push | `integration_signin_challenge`、`POST /api/student/signins/:id/gesture-challenge`、签到页 `.signin-anomaly-tip` |
| F1 附件对象存储 | `@aws-sdk/client-s3` + `@aws-sdk/lib-storage`：≤5MB PutObject、>5MB 分片、3 次重试；流式鉴权下载 / 预览（302 签名公开短链、防 XSS 响应头）；班级 500MB 配额、上传频控 20/分、启发式扫描 + 可选 ClamAV；迁移脚本 `--dry-run/--verify/--rollback` | `file-storage.js`、`virus-scan.js`、`scripts/migrate-files-to-s3.js`、`integration_file.storage_driver/storage_key` |
| G2 Web Push | `web-push` + 自建 VAPID（env 优先，否则自动生成存 `integration_push_config`，不入仓库）；订阅 / 退订 / 偏好 / 测试；免打扰时段（UTC+8 跨午夜）；去重表；通知中心已读 / 未读 + 统一红点；定时器（复习到期 / 作业 24h / 考试临近） | `push-service.js`、`integration_push_*`、`integration_notification_*`、`/api/push/*`、`/api/notifications/read`、`sw.js` push/notificationclick |
| H4 新课程 | 《机器学习基础》《数据科学实战》各 7 节、8 个知识点、14 道带误解反馈与渐进提示的自测题；5 个 2D 实验室（线性回归、逻辑回归、K-Means、描述统计与离群值、A/B 两比例检验） | `builtin-courses.js`、`integration/web/ml-labs.js`、`app.js` 课程实验室通用挂载 |

## 3. 门禁与结果

- **单元测试**：`integration/server npm test` **42/42**；`apps/ai-engine npm test` **12/12**；新增 `test/v1.1.test.js`（A5 / D3 / D4 / E4 / F1 / G2 / H4 七组用例），`course-feedback.test.js` 扩展到 48 题、全部通过。
- **生产沙箱自检**：`docker exec studyflow-integration-1 node /app/server/sandbox-security-check.js` **18/18**，模式 `userns+pid+net+ipc+uts+prlimit`，`requireIsolation=true`；Python / JavaScript / C / C++ accepted；`RLIMIT_NPROC=32`、`FSIZE=67108864`、`CPU=2`、`AS=256MB` 已生效；内存超限 / 输出洪泛 / 死循环拦截；C 第二次编译 `compileCache=hit`（96ms → 12ms）。
- **版本与健康**：`https://study.badhope.top/api/health` → `version=1.1.0`，`schemaVersion=1`，`codeSandboxIsolation.mode=userns+pid+net+ipc+uts+prlimit`，`storage.driver=s3`、`s3Configured=true`、`bucket=playedu`；SW `studyflow-v1.1.0-1`（预缓存新增 `/arch-estimator.js`、`/ml-labs.js`）。
- **生产 Playwright**：**43/43 通过**，零 pageerror / 零 console error / 零 5xx；覆盖：
  - 公开端：课程中心 6 门课、新课程星图、5 个 2D 实验实际交互（线性回归 MSE 1.667→1.017、逻辑回归自动训练、K-Means 单步 + 点击加点、离群值均值变化、A/B 大样本显著）、A5 层增删与 batch 重算、v1.0 深度学习注意力 / RNN 回归。
  - 教师 / 学员：D4 两学员题序不同且各自刷新稳定；E4 手势倒计时 / 挑战 token / 绘制成功 / 教师记录统计，定位超范围异常提示（1,801,739 米，允许 50 米，超出 36034.8 倍）与 `anomalyRejects=1`；F1 作业附件上传、S3 入库、未登录 401、签名 302 预览、内联安全头、鉴权 attachment 下载、学员作业页预览按钮。
  - G2：通知中心与推送面板、VAPID 公钥（66+ 字符 base64url）、偏好保存 23:00–07:00 生效并恢复 22:00–08:00。
  - 手机 390×844：课程中心 / 机器学习实验室 / 学员首页零横向溢出（修复了 classic 顶栏 `user-chip` 溢出 127px 的问题）。
- **数据清理**：e2e 创建的测验、手势 / 定位签到、作业、提交、附件（S3 对象 + DB 行）与 `learn_event` 测试事件全部清理；`integration_file=0 / integration_homework=0 / integration_quiz=0 / integration_signin=0`，S3 无测试残留。
- **截图**：15 张实拍 WebP 在 `docs/screenshots/v110/`（课程中心、新课程、5 个实验、A5 工具箱、通知中心推送面板、手势 / 定位签到、学员桌面 / 手机首页、手机课程中心与实验室）。

## 4. 边界与说明

- **Web Push 真机送达**：本机验证了 VAPID 生成、订阅状态、偏好、SW `push/notificationclick` 代码与服务端推送逻辑；真实设备通知需要用户在 HTTPS 页面授权并实际订阅（无头 Chromium 无推送服务），iOS 需 ≥16.4 且「添加到主屏幕」后才支持 Web Push；未授权时不打扰。
- **ClamAV**：内置 clamd `INSTREAM` 客户端（`CLAMAV_HOST/PORT/REQUIRED`），生产默认未部署病毒库守护进程，启用启发式扫描（EICAR / MZ / ELF / 危险扩展名）；部署 ClamAV 侧车后即可叠加查毒。
- **代码沙箱权限**：依赖容器 `security_opt: seccomp:unconfined` 以允许 `unshare`；沙箱进程映射为容器内 uid 1（外层 nobody），无网络命名空间；`/app` 为 root 所有，如需进一步阻止读取应用源码可在宿主机/镜像层 `chmod 700 /app`（本轮未改，以免影响容器内 Node 读取静态资源）。
- **对象存储**：历史 `integration_file` 迁移脚本已提供并在本地/生产空数据集上保持幂等；生产目前为空（0 个旧附件），新上传全部 `storage_driver=s3`；`integration_class_resource` 资料仍写本地卷（其预览走 kkFileView / 公开短链），F1 要求迁移的作业附件已完成。
- **旧版本兼容**：无旧版兼容层；数据库通过 `ensureSchema` 幂等 `ALTER TABLE` 新增列（`integration_quiz.shuffle_questions`、`integration_file.storage_driver/storage_key`）并新建推送 / 通知状态表。
