# StudyFlow v1.6.3 全站真实验收与审计修复记录

日期：2027-01-02（Asia/Shanghai）

> 本轮不是「计划书勾完 / 单测通过」即结束，而是按生产真实状态、真实账号、真实写入链路、权限边界与同类产品能力逐项检查。检查发现 2 个真实代码缺陷并修复上线复验，其余为已知外部边界或运营数据现实。

## 1. 生产巡检结果

| 检查项 | 结果 |
| --- | --- |
| 生产健康 | `/api/health` = `ok=true, version=1.6.3, schemaVersion=3`；AI 引擎 `status=ok, version=1.6.3`；巡检脚本 `fail=0 disk=46%` |
| 生产日志 | 部署及验收后 integration / ai-engine 最近 10 分钟无 error / failed / exception / warn |
| 数据库盘点 | 用户仍为示范数据（学员 2、教师 1、班级 1）；核心表有试跑数据，`integration_discussion`、`integration_wrong_*`、`integration_push_subscription` 等尚无真实业务量，属运营数据现实而非接口故障 |
| 接口 GET 巡检 | 学员 28 个、教师 20+ 个 GET 接口全部 200；详情页、成绩册、逐题分析、签到二维码、直播考勤等均通过 |
| 权限边界 | 未登录访问教师/学员接口 401；学生访问教师接口 403、教师访问学生接口 403；学生访问非本班/非本人资源被拒绝；附件下载仅限本班作业或本人文件；公开 SRS 回调依赖随机 stream_key；`/api/public/files/:id` 走签名 + 过期校验 |
| 真实写入链路 | 临时学员（uid=4/5，已清理）实测内置课自测 → 错题本 → 掌握标记 → 错题重练 → 导出 CSV → 删除重练，全部 200；`learn_event` 写入、BKT 摘要更新与错题本导出链路正常 |
| 页面巡检 | 全站 28 个主要路由、班级主/子页签 59 次点击（学员桌面 18 / 学员手机 18 / 教师 23）全部 PASS；登录/注册/找回密码弹窗、自建课、证书、错题本、复习、教师工作室、课程编辑器、管理后台 4 个页签均 PASS；390px 手机无横向溢出 |
| 已知预期日志 | 匿名访问登录页 / 公开证书页时 `/api/me` 返回 401，浏览器控制台会记一条 401 网络日志，页面功能正常，不视为缺陷 |
| 外部边界 | iOS 无 IPA（Linux 无 Xcode，维持增强 PWA）；Android 通知为 15 分钟 `AlarmManager` 轮询（非 FCM / 厂商推送）；企业微信 `WECHAT_WORK_WEBHOOK_URL` 未配置；GitHub Actions 登录态 e2e 需 secrets；ClamAV 以可选 profile 运行 |

## 2. 本轮发现并修复的真实缺陷

### 2.1 随堂测验「最高分摘要」与「复盘答案」不一致

- **现象**：`GET /api/student/quizzes/:id` 的总分、答对题数取最高分答卷，但 `myAnswers` 取最近一次作答。当学员第一次得 100 分、第二次得 0 分且次数用尽时，复盘页显示「总分 100 / 最高分答对 2/2」，但逐题却按第二次答卷标记答错，自相矛盾。
- **修复**：`integration/server/src/recap-routes.js` 的 `myAnswers` 改为 `canReview && best ? best.answers : null`；`integration/web/app.js` 复盘提示统一改为「以下为最高分答卷与解析」。
- **生产真实验证**（临时学员 uid=6、临时测验 id=9，已清理）：第 1 次提交 `[1,1]` 得 100 分，第 2 次提交 `[0,0]` 得 0 分；`GET /api/student/quizzes/9` 返回 `my.score=100, my.correctCount=2, myAnswers=[1,1], review=true`，摘要与逐题答案一致。

### 2.2 内置课自测知识点映射失真

- **现象**：`/api/learn/quiz-event` 原本用 `course.graph.nodes.find(n => n.lesson === lessonIndex)`，同一课时有多个知识节点时所有题都记到第一个节点（如深度学习第 1 课激活函数题被记到「神经元与感知机」）；无知识图谱的课程则全部笼统记到课程名。
- **修复**：`integration/web/builtin-courses.js` 为多节点课时补充逐题 `quizKps` 映射；`integration/server/src/tutor.js` 新增 `builtinQuizKnowledgePoint()` 优先按题目映射到图谱节点、无映射回退课时节点、无图谱课程回退课时标题；`index.js` 的 `/api/learn/quiz-event` 改为调用该函数。
- **生产真实验证**（同一临时学员）：提交深度学习第 1 课第 1 题错误答案后，接口返回 `knowledgePoint="激活函数与 MLP"`；`GET /api/student/wrong-book` 中错题知识点同步为「激活函数与 MLP」，不再错误归到「神经元与感知机」。

## 3. 回归测试、版本与发布

- 新增 `integration/server/test/v1.6.3.test.js`：覆盖最高分复盘答案一致性、内置课知识点映射（含 `quizKps` 与图谱节点校验）、版本全链路。
- 本地测试：integration **85/85**、AI 引擎 **12/12**、`bash scripts/ci-studyflow.sh` 通过、ESLint 0 error。
- 版本全链路 1.6.3：integration / AI package+lock、`ENGINE_VERSION`、知识追踪 / 学习记忆 / 掌握路径版本、SW `studyflow-v1.6.3-1`、巡检脚本默认 1.6.3、知识追踪/掌握路径/记忆断言同步。
- Android 1.6.3 / versionCode 1603 同签名重建：APK 25086 bytes，sha256 `810b0e06d41f77149465fc33dbe588dfe43b7c0123809a3f74b3437500733924`；证书 SHA-256 `7b01c2ccd368bbba68d886ca30483bc946322359e770c08c5c08cd452fcfe674`（与 1.2.0 起一致，可直接覆盖安装）。
- 生产部署：
  - 备份 `/opt/studyflow/backups/playedu-20270102-062729.sql.gz.enc`（58128 bytes）；
  - 回滚镜像 `studyflow-integration:v162-backup`、`studyflow-ai:v162-backup`；
  - 新镜像 `studyflow-integration:0.2.3`、`studyflow-ai:0.2.3`，`.env` 已切换并重建容器；
  - 生产 `/api/app/version`：web 1.6.3；android 1.6.3 / 1603 / 25086 bytes / sha256 `810b0e06...`；
  - `/opt/studyflow/scripts/studyflow-healthcheck.sh` 已同步为 1.6.3 并执行 `fail=0 disk=46%`；
  - 临时验收数据（uid=6、quizId=9、2 次 attempt / submission、learn_event 5 条、audit 记录等）已清理并逐表计数为 0。
- 页面回归：特殊页面巡检除匿名 `/api/me` 预期 401 外全部 PASS；部署后 API 与日志无回归。

## 4. 对照成熟产品的能力判断

- **已具备且可对比**：课程视频与字幕、自建课程 / 章节 / 课时、班级空间、随堂测验（单选/多选/判断/填空/计算/代码，乱序与抽题）、正式考试（多种题型、代码判题、防切屏违规记录、成绩分析）、作业提交与批改、签到（二维码/手势/位置）、直播推流与回放、白板、举手、随机分组、课堂竞赛、通知中心（Web Push / 邮件 / 企业微信通道可选）、AI 学习导师与记忆快照、BKT 知识追踪、掌握路径、今日学习计划、错题本与重练、证书、教师工作室与管理后台。
- **明确未覆盖 / 外部受限**：原生系统级推送（当前 Android 15 分钟轮询、无 FCM；iOS 仅增强 PWA 无 IPA）；企业微信机器人未配置；GitHub Actions 登录态 E2E 需 secrets；高并发直播与万人课堂未做压测；真实院系班级与长期教学数据尚未导入，讨论、错题等表的真实业务量仍为 0——这是运营/数据边界，不是接口或页面缺陷。
- **本轮未强上 3D**：维持 2D 优先，仅已有 3D 星图等按需增强；不为凑功能增加重资源或花哨交互。

## 5. 结论

本轮审计确认的 2 个真实逻辑缺陷已修复、有回归测试、已在生产用真实账号和真实写入链路复验，临时数据已清理；其余能力按成熟产品对照列为外部边界或运营数据缺口，未发现新的阻塞级页面/接口/权限故障。
