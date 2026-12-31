# StudyFlow v1.5.0 全量缺陷扫描与依赖替换计划

- 目标：对全仓代码做静态扫描与逐模块人工审计，找出并修复真实缺陷；能用成熟依赖替代的手写实现直接替换。
- 基线：v1.4.0（commit `e6846ce9`，schema v2）。
- 验收口径：每项缺陷有可复现说明与回归验证；单测 / CI / 生产健康 / 真实浏览器冒烟全部通过后交付。

## 一、静态扫描

- [x] ESLint 9 + globals 扫描 `integration/server/src`、`integration/server/test`、`integration/web`（排除 vendor）、`apps/ai-engine/src`、`scripts`
- [x] 规则覆盖 `no-undef`、`no-dupe-keys`、`no-unreachable`、`no-const-assign`、`no-redeclare`、`no-self-assign`、`no-dupe-else-if`、`no-fallthrough`、`no-unsafe-finally`、`no-unsafe-negation`、`no-import-assign`、`no-obj-calls`、`no-promise-executor-return` 等
- [x] 扫描发现的 24 处 `no-undef` 真实运行时缺陷全部修复，复扫 `no-undef = 0`
- [x] 全量 JS `node --check` 语法检查（syntax_fail = 0）
- [x] 路由清单核对：`/api/teacher/*`、`/api/admin/*` 全部具备教师/管理员鉴权；无重复 method+path

## 二、运行时缺陷修复

- [x] 代码题常量 `CODE_DEFAULT_LANGUAGE / CODE_DEFAULT_TIME_MS / CODE_DEFAULT_MEMORY_MB` 未从 `question-utils` 导出导致 `index.js` 自定义出题/评测路径 `ReferenceError`
- [x] SRS 录制回调 `PUBLIC_SRS_URL` 未定义（实际常量为 `SRS_HTTP_PUBLIC_URL`）
- [x] 错题本 `WRONGBOOK_UNCLASSIFIED` 拼写错误（实际常量为 `WRONG_BOOK_UNCLASSIFIED`）
- [x] 教师邀请注册成功跳转后调用未定义 `route()`
- [x] 作业延期 8 小时时区错误：前端 `datetime-local` 被 `toISOString()` 转 UTC，服务端按容器本地时间解析；改为传本地墙钟、服务端 `parseDateTime` 按 +08:00 解析并格式化
- [x] `v12-routes` `dbMs` 依赖容器时区，改为注入 `dbTimeMs`
- [x] 课程问答 `GET /api/courses/:courseId/questions` 缺少访问校验，任意登录用户可读非本班教师自建课问答；补 `builtinOrSelfAccess` 并清理重复查询
- [x] 私信可向任意角色/用户发消息与读会话；限制同一班级内师生互发，同角色或无共同班级返回 403；邮件限流键改用 `role:id`
- [x] 推送订阅按 `role` 过滤，避免 `admin_users.id` 与 `users.id` 相同导致跨角色串号；退订/状态查询同步按角色
- [x] 通知偏好 `integration_notification_pref` 与通知已读状态 `integration_notification_state` 主键仅 `user_id` 导致角色冲突；schema v3 升级为按角色联合主键并更新全部读写查询
- [x] 学习进度 `normalizeLearnRecord` 对 `last: null` 执行 `Number(null) = 0`，导致远端空 `last` 覆盖本地进度
- [x] 学习进度首次拉取失败即标记已同步、整会话不再重试；并发调用重复请求；切换账号后过期响应可能写入新账号；离线/本地独有进度不回传服务端
- [x] 教师退出未清理计时器与 `learnHydratedFor`；学生退出未清理计时器
- [x] Service Worker 预缓存缺少 `app.js` 静态导入的 `eventsource-parser` 运行时模块（index/parse/errors），离线首次打开会 import 失败
- [x] 题库导入导出：计算题 `value|tolerance` 无法回读；缺失答案被 `Number(null/空串) = 0` 静默当成 A/正确；多选题单答案被接受；填空全角 `｜` 未拆分
- [x] 文本题库解析：仅支持选项换行写法、内联选项丢失；用选项文本直接拼正则，遇到 `(a+b)` 等字符会错配或抛错；重写为按选项标记位置截取
- [x] 判断题布尔/字符串归一化口径不一致（`true` 在存储归一化为 1 错误、在录入归一化为 0 正确）
- [x] 计算题对象答案 `{value,tolerance}` 在 `examReferenceText` 输出 `[object Object]`
- [x] 题库导入宣称支持 `.xls`，实际 ExcelJS 只能读 `.xlsx`；改为明确拒绝并提示另存为 `.xlsx`，同步前端 accept 与文案

## 三、成熟依赖替换手写实现

- [x] `v12-routes.js` 手写 CSV 状态机 → `csv-parse/sync`（支持单元格内换行、BOM、转义引号、不规则列数）
- [x] `external-search.js` 正则去 HTML 标签/实体 → `html-to-text`（处理标签、实体、脚本/样式与空白）
- [x] `package.json` / `package-lock.json` 新增 `csv-parse@^7.0.3`、`html-to-text@^10.0.1` 并安装验证

## 四、测试、版本与发布

- [x] 新增 `integration/server/test/v1.5.test.js` 回归测试并更新历史测试中的版本号断言
- [x] integration 单测 70/70、AI 引擎单测 12/12、`scripts/ci-studyflow.sh` 通过
- [x] 版本统一 1.5.0：integration / ai-engine / 两个 package-lock / 知识追踪 / 学习记忆 / 掌握路径 / `ENGINE_VERSION` / SW 缓存 `studyflow-v1.5.0-1`；schema 版本 3
- [x] 生产部署前备份；镜像备份标签 `v140-backup`；同步源码与依赖后重建 integration / ai-engine 并验证 `/api/health` 1.5.0 / schema 3
- [x] 生产巡检脚本默认 EXPECT_VERSION=1.5.0 / EXPECT_SCHEMA=3，巡检 `fail=0`
- [x] 生产 Playwright 冒烟 12/12；SW 预缓存含 eventsource-parser；API 回归：同角色私信 403、同班师生会话 200、延期时区落库正确、CSV 含换行与计算题导入成功并清理
- [x] 验收记录 `docs/v150-bug-scan-acceptance.md`、README 索引更新
