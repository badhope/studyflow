# v1.7.0 收尾计划（v1.6.3 剩余 4 类边界逐项清零）

> 目标：把 v1.6.3 验收中列出的 4 类未闭环项真正做完并留证据，再决定是否完结。
> 约束：真实生产验证、临时数据全清理；不伪造外部凭据；不夸大能力；公开仓三端同步。

## 1. Android 原生推送与 iOS
- [ ] 1.1 修复 GitHub Actions `test` job 的 `package-lock.json` 污染（busboy 1.6.0 / type-is 1.6.18 / big-integer 1.6.52），`npm ci` 复验
- [ ] 1.2 增加 lockfile 防回归测试，锁死“版本号替换不得污染依赖”
- [ ] 1.3 Android 新增 `NotifyService` dataSync 前台服务：登录后每 20 秒轮询 `/api/notifications`，保留 15 分钟 AlarmManager 兜底；处理 Android 15 6 小时超时
- [ ] 1.4 Manifest 增加 `FOREGROUND_SERVICE` / `FOREGROUND_SERVICE_DATA_SYNC` 与 service 声明；退出登录/401 自动停服务
- [ ] 1.5 v1.7.0 / 1700 同签名构建 APK，aapt2/apksigner 校验证书与组件
- [ ] 1.6 iOS PWA 推送面板区分“未添加到主屏幕”，给出 iOS 16.4+ 主屏幕安装指引；SW push/click 保留回归测试
- [ ] 1.7 文档如实写明：Android 非 FCM/厂商通道；iOS 无原生 IPA（Linux 无 Xcode）

## 2. 真实业务验证 / 压测 / 长期稳定性
- [ ] 2.1 新增 `scripts/e2e-business-studyflow.py`：建班、绑课、加人、公告、测验复盘、作业提交批改、投票、讨论回复点赞、签到、自动分组、考试发布/作答/交卷/导出
- [ ] 2.2 在 v1.7.0 生产执行全流程并保存报告，finally 清理临时班级/学员/考试（含 SurveyKing 项目）
- [ ] 2.3 压测：并发读取核心接口 60 秒，记录 QPS、p50/p95、错误率、5xx
- [ ] 2.4 稳定性：持续 10 分钟健康/核心接口巡检 + 容器资源/日志检查；不把 10 分钟说成 24 小时
- [ ] 2.5 提供 24 小时 soak 脚本（可选 cron），文档说明未实跑 24 小时

## 3. 企业微信 webhook 与 GitHub Actions 登录态 e2e
- [ ] 3.1 `badhope/studyflow` 配置 4 个 Actions secrets（SF_STUDENT_EMAIL/PASSWORD、SF_TEACHER_EMAIL/PASSWORD）
- [ ] 3.2 企业微信通道真实 HTTP 模拟端点测试（POST + markdown + URL + errcode）
- [ ] 3.3 生产真实 webhook 需用户自有企业微信群机器人 URL；未提供时保持安全跳过并在通知中心如实显示“未配置”，不伪造已配置

## 4. 竞品逐功能对标矩阵
- [ ] 4.1 检索超星学习通/雨课堂/云班课/Moodle 官方资料，产出 `docs/V170-BENCHMARK-MATRIX.md`
- [ ] 4.2 每项标注领先/持平/部分/缺口与 StudyFlow 代码证据
- [ ] 4.3 列出 P0/P1 缺口与后续版本优先级，明确“不能宣称全面超越”

## 5. 发布收口
- [ ] 5.1 版本号全链路 1.7.0 / 1700，单测、ESLint、AI 引擎测试通过
- [ ] 5.2 构建镜像、生产备份、回滚 tag、部署、健康检查 fail=0
- [ ] 5.3 GitHub Actions 新提交两 job 全绿（含登录态 e2e）
- [ ] 5.4 三端同步 main + tag v1.7.0；更新 README 索引、验收文档与 memory-hub
