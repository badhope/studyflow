# v1.2.1 代码体检、清理与模块化验收（2026-12-31）

> 计划：`docs/V121-CODE-HYGIENE-PLAN.md`（全部勾选）。线上：https://study.badhope.top ；版本 `1.2.1`，数据库 schema 仍为 `2`（无库表变更）。

## 1. 模块化拆分
| 模块 | 行数 | 职责 |
|---|---|---|
| `integration/server/src/schema.js` | 1031 | v2 建表、旧结构拒绝、幂等补列、schema_version 推进（从 index.js 拆出） |
| `integration/server/src/session.js` | 49 | HS256 JWT、HttpOnly/Secure Cookie、parseCookies、auth 中间件 |
| `integration/server/src/v12-files.js` | 70 | v1.2 S3/本地文件存取、Range 流式播放/下载 |
| `integration/web/utils.js` | 56 | esc/$/$$/pad、北京时间解析与格式化、时长、问候语、todayText |
| `integration/web/ai-render.js` | 91 | AI Markdown + 公式占位 + marked + DOMPurify + 表格/代码块/链接增强 |
- `index.js` 10454 → 9394 行；`v12-routes.js` 1521 → 1469 行；`app.js` 10434 → 10289 行；合计净减约 1300 行内联代码。
- 新模块全部被实际引用，SW 预缓存加入 `/utils.js`、`/ai-render.js`。

## 2. 去除旧代码与旧内容
- 删除后端 `LINKS` 常量与 `/api/me`、登录、注册、自动登录响应中的 `links` 字段；移除前端 `state.links` 全部引用（含 v12 注册成功分支、直播链接判断）。
- 顶栏、学员首页、班级页、教师首页、教师快捷入口共 8 处外部 PlayEdu/SurveyKing 链接全部替换为站内 `#/learn`、`#/resources`、`#/admin`、`#/teacher/studio`。
- 用户可见的 `SurveyKing`、`PlayEdu 课程`、`PC 学习端`、`手机 H5`、`考试系统 ↗` 文案全部清理；仅服务端保留单一 `LEGACY_PLAYEDU_PC_URL` 给已绑定旧 PlayEdu 课程的外链兜底（不影响主站新课程）。
- 清理旧版登录/注册返回的多余外链配置与“旧版安全边界”等注释表述，接口契约更小更清晰。

## 3. 版本与缓存
- `integration/server`、`apps/ai-engine` 的 package.json + package-lock 根包版本 → `1.2.1`；`ENGINE_VERSION` → `1.2.1`；知识追踪/学习记忆/掌握路径 version → `v1.2.1`。
- Service Worker：`studyflow-v1.2.1-1`，PRECACHE 增加 `utils.js`、`ai-render.js`。
- 生产 `/api/health` = `1.2.1 / schemaVersion 2`；AI 引擎 `/api/health` = `1.2.1`；安卓 APK 同步为 1.2.1（versionCode 1201，同签名可覆盖安装）。

## 4. 测试与门禁
- 新增 `integration/server/test/v1.2.1.test.js` 4 项：后端模块化、前端模块化、旧入口/旧文案清理、版本统一。
- `integration/server npm test` **55/55**，`apps/ai-engine npm test` **12/12**，`scripts/ci-studyflow.sh` 通过。
- 生产镜像 `studyflow-integration:0.2.0`、`studyflow-ai:0.2.0` 已 commit 并 compose 重建；部署时发现并修复 `createSchema` 解构调用错误一次，随后健康与页面均通过。

## 5. 生产浏览器验收
- `scripts/e2e-studyflow.py`：游客/学员桌面 5 页/学员手机 2 页/教师 4 页，**12/12 PASS，0 页面错误、0 个 5xx、0 横向溢出**。
- 额外检查 `#/assistant`：无 pageerror，语音输入与朗读按钮存在；学员首页 DOM 不再含 `SurveyKing`、`学习端 ↗`、`手机 H5 ↗`、`考试系统 ↗`。
- 新截图 5 张 `docs/screenshots/v121/`：student-home、learn-home、assistant、mobile-home、teacher-home。

## 6. 边界
- 本次为补丁版代码卫生与清理，不新增功能、不改数据库；旧 PlayEdu 已绑定课程的外链仍保留环境变量兜底（教师绑定旧课程时可用）。
- iOS/ClamAV/微信通知等 v1.2.0 既有外部边界不变。
