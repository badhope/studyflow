# StudyFlow v1.0.0 总计划验收报告（2026-12-30）

## 1. 发布信息

- 线上：`https://study.badhope.top`，`/api/health` 返回 `version: 1.0.0`、`schemaVersion: 1`、`codeSandboxIsolation.mode: prlimit`（如实报告）。
- 版本：`integration/server` / `apps/ai-engine` 均 `1.0.0`；Service Worker `studyflow-v1.0.0-1`，新增预缓存 `/dl-extra-labs.js`、`/glossary.js`、`/vendor/flv.min.js`。
- 生产：容器 `studyflow-integration-1`、`studyflow-ai-engine-1` 重建 healthy；数据库新增表 `integration_study_plan_check`、`integration_memory_snapshot`、`integration_resource_text`、`integration_targeted_practice`、`integration_ai_favorite`、`integration_exam_settings`、`integration_exam_integrity_event`、`integration_class_recap`、`integration_live_recording`、`integration_homework_submission_history`；`integration_homework` 新增 `rubric_json` 列。
- 香港直播入口 `hk2`（187.53.95.4）SRS 已开启 DVR 录制（`deploy/srs.conf`，备份 `srs.conf.bak-v25`），`on_dvr` 回调写入回放索引，前端用 vendor `flv.js` 播放。

## 2. 自动化结果

| 项目 | 结果 |
| --- | --- |
| `integration/server npm test` | 35/35 通过（新增 `master-plan-v1.test.js`：路由/前端模块/沙箱隔离/版本统一） |
| `apps/ai-engine npm test` | 12/12 通过 |
| 生产 Playwright（新脚本 `/tmp/sf-v1-test/test_v1.py`） | 30/30 通过：桌面学员 + 教师 + 手机 390×844；零 pageerror、零 console error（忽略登录前 401 探测）、无 5xx、手机零横向溢出 |
| 生产 API 冒烟 | `/api/student/study-plan`、`/api/student/wrong-book`、`/api/assistant/memory/history`、`/api/assistant/favorites`、`/api/notifications`、`/api/app/version`、`/api/teacher/classes/1/recaps`、`/api/screen/1?key=…` 全部 200 |
| 备份校验演练 | 生产 `mysqldump` → tar → AES-256 加密 → `scripts/verify-backup.sh` 解密并核对 `users / integration_class / integration_class_member / integration_homework / integration_exam` 全部通过 |
| RAG 依赖验证 | 生产容器内 `pdfjs-dist/legacy/build/pdf.mjs` 可加载、`mammoth` 可加载、`resource-rag` 导出 5 个函数 |

## 3. 实拍截图（`docs/screenshots/v100/`）

- `v100-learn-home.webp`：课程中心首页（实验数量更新）
- `v100-search.webp`：Ctrl+K 全局搜索（含内置课程）
- `v100-notifications.webp`：通知中心
- `v100-review.webp`：今日学习计划 / 复习页
- `v100-realtf.webp`：TensorFlow.js 真实小模型实时训练（决策边界 + loss）
- `v100-rnn.webp`：RNN / LSTM / GRU 2D 实验室
- `v100-glossary.webp`：术语表抽屉
- `v100-teacher-class.webp` / `v100-teacher-recap.webp`：教师课堂页 + 课堂 AI 复盘弹窗
- `v100-mobile-home.webp` / `v100-mobile-lesson2.webp`：手机 390 宽度首页与课时多实验室

## 4. 主要交付内容

- **A 内容**：RNN/LSTM/GRU 2D 实验室、过拟合/正则化 2D 实验室、Embedding 与位置编码 2D 实验室、TensorFlow.js 真实小模型（H2）；课时多实验室 tab；100+ 术语表抽屉；基础课 20 道自测误解反馈 + 渐进提示；课程块扩展图片/资料链接；工具箱 FLOPs 输出。
- **B 学习闭环**：错题本支持填空/计算/编程题与班级/题型筛选、移除恢复；错题重练支持新题型；今日学习计划 `#/review`；导师记忆历史快照；加权趋势。
- **C AI 导师**：AI 错题分级讲解；AI 针对性练习（题库→内置自测→AI 生成兜底）；班级资料 RAG（pdfjs-dist / mammoth / MiniSearch）；AI 回答导出 Markdown、收藏笔记；资料重建索引。
- **D 考试**：多知识点/难度区间抽题规则；切屏自动交卷阈值、全屏、复制粘贴/右键/离线事件；考试题序按人/按次打乱；代码相似度查重；错题重练打印样式。
- **E 课堂**：SRS DVR 录制 + `on_dvr` 回放入口；课堂 AI 复盘（确定性统计 + AI 润色，可发布为公告）；投屏历史场次切换（签到/抢答/投票/测验）；白板导出 PNG；签到一键提醒未签到学员。
- **F 作业**：提交多次历史版本、Rubric 评分标准、批量打包下载 ZIP、AI 批改建议；附件基础病毒扫描、班级配额、kkFileView 在线预览。
- **G 体验**：Ctrl+K 全局搜索（班级/课程/资料/公告/讨论/作业/测验/考试/题库/内置课程）；通知中心；安卓版本检测；可访问性（focus-visible、reduced-motion、skip 焦点样式、print 样式、content-visibility）；备份校验脚本。
- **H 生态与发布**：`docs/ecosystem-decisions.md`、`docs/licenses.md`；版本号统一 1.0.0；三端同步与 tag `v1.0.0`。

## 5. 仍保留的边界（未冒称完成）

- A5 交互式层配置器、D3 强隔离/编译缓存、D4 随堂测验题序、E4 动态二维码/手势、F1 RustFS 迁移、G2 真实 Web Push、H4 可选新课：见 `docs/MASTER-PLAN.md` 第 7 节，均保持 `[~]` 或 `[ ]` 并写明原因。
