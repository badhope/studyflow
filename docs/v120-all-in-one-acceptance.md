# v1.2.0 一次性补齐计划验收报告（2026-12-31）

> 对应计划：`docs/V12-ALL-IN-ONE-PLAN.md`（10 节全部勾选）。线上：https://study.badhope.top 。
> 结论：v1.2.0 已部署生产并通过真实数据库/真实页面验收；单测 51/51、AI 引擎 12/12、CI 脚本通过、生产 Playwright 关键页 0 错误 0 溢出。外部硬边界单列在第 6 节，不冒充完成。

## 1. 交付内容
- **账号与治理**：公开学员注册、教师邀请码注册（协议必勾）、忘记密码邮件重置（15 分钟一次性 token）、登录后改密；管理员后台（用户新建/启停/解锁/重置密码/院系/导出 JSON/注销、教师邀请码、审计日志）；隐私说明与用户协议写入注册弹窗。
- **主站内容生产**：教师课程工作室（课程/章节/课时 CRUD、图文正文、视频上传走 S3 或本地、Range 播放、SRT/VTT 字幕转 VTT）；学员自建课播放器、15 秒学习心跳、完成课时自动发结课证书、证书公开验证页 `#/certificate/:code`；课程问答与教师回复推送、学习笔记。
- **内置内容**：新增《机器学习进阶：评估、调参与集成》《深度学习工程实践：从训练到部署》各 7 节，内置课程共 8 门 45 节、自测 76 题（全带选项级反馈与提示）；课程分类筛选保留。
- **数据一致性**：内置课自测写入 `learn_event`（`builtin_quiz_submit`）并接入知识追踪/错题本；进度同步 `revision` + 服务端并集合并；学习时长 `integration_study_time` 15 秒上报。
- **评估与作业**：题库导入导出（xlsx/csv/json/docx/txt/md，`question-io.js` 标准化与逐行错误明细）；成绩册矩阵 + 权重总评 + CSV；Rubric 逐项评分、自评/互评（顺序分配、单份提交）、教师批注（`annotations_json`）、分组自动分组、分组作业、迟交策略与按人延期；学生作业页展示教师评分项与逐条批注。
- **签到增强**：拍照签到（S3/本地，教师查看）、动态二维码（HMAC 10 秒时间片，错误/过期 token 拒绝）、教师手动修正考勤状态与备注、考勤汇总/CSV。
- **互动直播**：聊天（4 秒轮询）、在线人数、15 秒观看心跳与时长、随堂单选答题与统计/关闭、观看记录 CSV。
- **管理后台与运维安全**：Cookie `Secure`、`/api/health` 精简、`/api/health/details` 教师鉴权；班级资料 S3 读写/Range/删除与 RAG；`deploy/docker-compose.yml` 增加可选 `clamav` profile 与 SMTP/ClamAV 环境变量；`/api/metrics` Prometheus 文本；CI workflow 与 `scripts/ci-studyflow.sh`；`scripts/e2e-studyflow.py` Playwright 冒烟入仓；生产每日加密备份 cron + 15 分钟巡检 cron（异常邮件告警）。
- **消息与 AI**：私信联系人/会话线程/附件/未读汇入通知中心、邮件提醒开关（需 SMTP）、60 秒频控；AI OCR（tesseract 本地中英文）、外部百科引用、用量/成本统计；AI 页新增浏览器语音输入与朗读按钮；教师自建课程图文/字幕进入 AI 导师 RAG。
- **OBE/多端**：学生 OBE 页面与教师班级 OBE/班级对比/学习时长/学情报告 CSV；安卓 APK 重建为 1.2.0（versionCode 1200、UA `StudyFlowAndroid/1.2.0`、`version.json`、`/api/app/version` 返回真实版本）。

## 2. 自动化与门禁
| 项 | 结果 |
|---|---|
| `integration/server npm test` | 51/51 通过（新增 `test/v1.2.test.js` 9 项） |
| `apps/ai-engine npm test` | 12/12 通过 |
| `scripts/ci-studyflow.sh` | 通过（node --check + 51 单测） |
| 仓内 Playwright 冒烟 | `scripts/e2e-studyflow.py`（只读，账号走环境变量） |
| 生产健康 | `1.2.0 / schemaVersion 2`，v1→v2 迁移前已备份 `playedu-pre-v1.2.0-20261230-171617.sql.gz` |

## 3. 生产真实数据与接口验收
- 真实班级 id 1 写入并保留：教师自建课 id 1《v1.2 真实课堂试跑课程 20261231》（1 章 1 课时、S3 视频 Range 206、VTT 字幕）、学员完成课时并获得证书 `H6Q3BBH76TH8`（公开验证 200）、课程问答 1 题 1 教师回复、学习笔记 1 条、师生私信 1 条。
- 作业 id 4：Rubric 3 项、学生 1/2 提交、自评 81 分、互评 74 分、教师批改 86 分并写入逐条批注（学生详情接口回读 `rubricScores`/`annotations`）。
- 签到 id 9/10/11：动态二维码错误 token 400 `qr_expired`、正确 token 200；拍照签到 S3 存图，教师读取 200；手动改状态与汇总 CSV 200。
- 直播 id 7：聊天、心跳在线 1、随堂题 1 题（选项 2 统计 1 票）、关闭、观看记录 JSON/CSV 200，已结束。
- 管理后台：创建/停用/激活/重置密码/导出/注销临时学员、邀请码生成/删除、院系创建/删除、审计日志、`/api/metrics` 全部 200；临时院系/邀请码/用户已清理，仅保留课程试跑数据。
- 修复的生产 SQL/逻辑缺陷：成绩册/学情报告/班级对比误查 `integration_exam_attempt.score` → 改查 `integration_exam_submission`；注销用户未清空院系外键导致院系无法删除；自建课问答推送链接 `tc-` 前缀死链；作业详情未回传评分项/批注；自建课播放器定时器切课累积；无 graph 基础课 OBE 节点兜底；题库文本解析答案截断与测试断言。
- 生产 SMTP 已配置（QQ 邮箱 465/SSL）并实测发信 `{"ok":true}`；`/api/settings/email-pref` 返回 `emailConfigured:true`。
- 加密备份实测：`/opt/studyflow/backups/playedu-20261230-172559.sql.gz.enc` 解密回读 `MySQL dump` 校验通过；巡检 `fail=0`；crontab 已安装每日 03:20 备份、每 15 分钟巡检。

## 4. 浏览器实机验收
- 1440×1000 学员：`#/student`、`#/messages`、`#/obe`、`#/my-certs`、`#/self-course/1`、`#/learn/deep-learning/0`、`#/assistant` — 0 pageerror、0 console error、0 个 5xx、横向溢出 0。
- 1440×1000 教师：`#/teacher`、`#/admin`、`#/teacher/studio`、`#/teacher/class/1` — 同上全 0。
- 390×844 学员：`#/student`、`#/obe`、`#/self-course/1` — 横向溢出 0、0 错误。
- 截图 8 张（WebP）：`docs/screenshots/v120/`（student-home/messages/obe/self-course/admin/studio/mobile-home/mobile-obe）。

## 5. 版本与发布
- 版本统一 `1.2.0`：integration/server（含 lock 根包）、apps/ai-engine（含 lock 根包）、`ENGINE_VERSION`、知识追踪/学习记忆/掌握路径 version、SW `studyflow-v1.2.0-1` 预缓存新增 `/v12.css` `/v12.js`。
- 生产镜像 `studyflow-integration:0.2.0`、`studyflow-ai:0.2.0` 已 commit/compose recreate；旧镜像备份 `v11-backup`。

## 6. 边界与未做（不冒充完成）
- **iOS 原生 IPA**：当前为 Linux 环境无 Xcode，无法构建签名 IPA；沿用 PWA「添加到主屏幕」方案。
- **ClamAV**：compose 已提供 `clamav` 可选 profile，但生产 4C/4G 未实际拉起（二进制扫描走既有启发式 EICAR/MZ/ELF + 上传大小配额）；启用需额外约 1–1.5G 内存。
- **安卓签名**：因旧 keystore 密码未留存，v1.2.0 APK 使用新 keystore（存 `memory-hub/personal/keystores/studyflow-android-release.keystore`）重新签名，旧 0.4.0 客户端需卸载重装；未新增原生推送，通知依赖 PWA Web Push/系统浏览器能力（WebView 内不保证推送）。
- **安卓原生分享/离线**：本次只更新版本、UA、下载与既有文件选择/定位/下载能力；未新增原生分享面板与离线课程下载。
- **真实课堂试跑**：本轮新增验收聚焦 v1.2 新增链路（自建课程/视频/字幕/证书/问答/笔记/作业/互评/Rubric/批注/分组/延期/签到/直播/私信/管理后台）；测验与考试沿用 v1.0.0 已验收链路，本轮未在生产新建测验/考试数据。
- **微信通知**：未接微信通道，邮件提醒需 SMTP（已配 QQ SMTP），站内通知+Web Push 保留。
