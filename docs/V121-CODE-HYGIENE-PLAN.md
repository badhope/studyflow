# v1.2.1 全量代码体检、清理与模块化计划（2026-12-31）

> 触发：v1.2.0 上线后继续检查完成情况，对现有全部代码做优化、去旧、模块化与强化。发布口径：`1.2.1`（补丁版，不改数据库 schema，兼容 v2）。

## 1. 体检结论（改动前）
- 后端 `integration/server/src/index.js` 10454 行，建表迁移、会话鉴权、业务路由全挤在一个文件；`v12-routes.js` 1521 行且内联文件存取。
- 前端 `integration/web/app.js` 10434 行，通用工具和 AI Markdown 渲染内联；顶栏/首页/教师工作台仍保留 8 处指向旧 PlayEdu/SurveyKing 站点的外链与旧品牌文案，`/api/me`、登录/注册仍下发废弃的 `links` 字段。
- 版本/缓存：SW 仍为 `studyflow-v1.2.0-1`，新拆模块未进预缓存。

## 2. 执行清单
- [x] 后端模块化：抽出 `schema.js`（建表/补列/schema_version）、`session.js`（JWT/Cookie/auth）、`v12-files.js`（S3/本地文件与 Range 流）。
- [x] 前端模块化：抽出 `utils.js`（转义/选择器/北京时间格式化/时长/问候语）、`ai-render.js`（Markdown + 公式 + DOMPurify 渲染工厂）。
- [x] 去旧代码：删除 `LINKS` 与 `/api/me`、登录、注册、自动登录响应里的 `links`；移除 `state.links` 全部引用；旧 PlayEdu 课程外链仅保留单一 `LEGACY_PLAYEDU_PC_URL` 兜底常量。
- [x] 去旧内容：顶栏/学员首页/班级页/教师首页/快捷入口全部改为站内 `#/learn`、`#/resources`、`#/admin`、`#/teacher/studio`；用户可见的 SurveyKing / PlayEdu 文案改为中性“在线考试引擎 / 班级课程”。
- [x] 版本升级：integration 与 ai-engine 及 lock、ENGINE_VERSION、知识追踪/学习记忆/掌握路径版本、SW `studyflow-v1.2.1-1` 统一 `1.2.1`；SW 预缓存加入 `utils.js`、`ai-render.js`。
- [x] 测试门禁：新增 `test/v1.2.1.test.js`（模块化/旧入口清理/版本），全量单测与 CI 脚本通过。
- [x] 部署验收：生产替换 integration + ai-engine 镜像、健康检查 `1.2.1`、Playwright 桌面 + 手机关键页 0 错误 0 溢出、无旧外链残留。
- [x] 发布：三端 main + tag `v1.2.1`，更新项目记忆与验收文档。
