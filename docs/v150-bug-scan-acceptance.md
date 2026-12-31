# StudyFlow v1.5.0 全量缺陷扫描与依赖替换验收记录

- 验收日期：2026-12-31
- 线上地址：https://study.badhope.top
- 结论：本轮静态扫描与逐模块审计中发现的真实缺陷均已修复并回归；两处手写解析器已替换为成熟依赖；生产已部署为 1.5.0 / schema 3，巡检与真实浏览器冒烟通过。未宣称“代码永远无 bug”；剩余边界见文末。

## 1. 缺陷与修复清单

| # | 缺陷 | 修复 |
| --- | --- | --- |
| 1 | `question-utils` 未导出 `CODE_DEFAULT_LANGUAGE / CODE_DEFAULT_TIME_MS / CODE_DEFAULT_MEMORY_MB`，`index.js` 代码题创建/评测路径会 `ReferenceError` | 模块导出并在 `index.js` 解构引入，回归断言三常量 |
| 2 | SRS `on_dvr` 使用了未定义变量 `PUBLIC_SRS_URL` | 改为 `SRS_HTTP_PUBLIC_URL` |
| 3 | 错题本空知识点使用了未定义变量 `WRONGBOOK_UNCLASSIFIED` | 改为 `WRONG_BOOK_UNCLASSIFIED` |
| 4 | 教师邀请注册成功后调用未定义 `route()` | 删除，仅保留 hash 跳转触发路由 |
| 5 | 作业延期 8 小时时区错误（前端 `toISOString()` 转 UTC 墙钟，服务端再按本地时间解析） | 前端直接提交 `YYYY-MM-DDTHH:mm`；服务端使用注入的 `parseDateTime` 按 +08:00 解析并格式化存储；`dbMs` 改用 `dbTimeMs` |
| 6 | `GET /api/courses/:courseId/questions` 无访问校验，任意登录用户可读非本班教师自建课问答 | 增加 `builtinOrSelfAccess(courseId, req.user)` 校验；删除无意义重复查询 |
| 7 | 私信可向任意用户发送/读取会话（跨班骚扰、同角色互发） | 新增 `canMessage`：只允许同一班级内师生互发/查看，否则 403；邮件限流键改为 `role:id` |
| 8 | 推送订阅/退订/状态与通知偏好只按 `user_id`，教师 `admin_users.id` 与学员 `users.id` 重合时串号 | 推送查询按 `role` 过滤；`integration_notification_pref` 与 `integration_notification_state` 升级为含 `role` 的联合主键（schema v3），全部读写加入角色 |
| 9 | `normalizeLearnRecord` 对 `last: null` 执行 `Number(null)=0`，导致合并/水合时远端空 `last` 覆盖本地进度 | `last` 先判断 null/空串再转数字；回归断言覆盖 |
| 10 | 学习进度首次请求失败也标记已同步，整会话不再重试；并发重复请求；切换账号时旧响应可能写入新账号；本地离线独有进度只合并不落库 | 请求成功后才标记；同账号并发共用 Promise；响应回来校验当前账号；遍历本地/远端课程并集并把本地独有进度 POST 回服务端 |
| 11 | 教师退出未清计时器与 `learnHydratedFor`，学生退出未清计时器 | 两处退出统一 `clearTimer()` 并清空同步标记 |
| 12 | SW 预缓存缺 `eventsource-parser` 的 `index.js / parse.js / errors.js`，离线首次打开会模块加载失败 | 三个运行时文件加入 PRECACHE；缓存名升级 `studyflow-v1.5.0-1` |
| 13 | 题库导入导出计算题 `value\|tolerance` 无法回读；缺失答案被 `Number(null/空串)=0` 静默当作 A/正确；多选单答案被接受；填空全角 `｜` 不拆分 | `parseAnswer` 兼容 `value\|tolerance`；空答案/空选项 token 拒绝；多选要求至少 2 个正确项；填空分隔符支持 `|｜` |
| 14 | 文本题库解析只支持选项换行写法、内联选项丢失；且用选项文本直接拼正则，遇 `(a+b)` 等字符会错配或抛错 | 重写 `parseQuestionText`：按答案/解析/选项标记位置切分，选项内容原样截取，支持内联与换行选项、解析与多选答案 |
| 15 | 判断题 `true` 在 `normalizeStoredQuestion` 归一成 1（错误），在 `normalizeQuestionItem` 归一成 0（正确） | 统一 true/“正确”/A → 0，false/“错误”/B → 1，数字 0/1 保持 |
| 16 | 计算题对象答案 `{value,tolerance}` 使 `examReferenceText` 输出 `[object Object]` | 解构 `value` 与 `tolerance` |
| 17 | 题库导入宣称支持 `.xls`，ExcelJS 实际只能读 `.xlsx` | 明确拒绝 `.xls` 并提示另存 `.xlsx`；前端 accept 与帮助文案同步 |
| 18 | 手写 CSV 解析器不支持单元格内换行/转义等边界 | 替换为 `csv-parse/sync` |
| 19 | 手写正则去 HTML 标签/实体 | 替换为 `html-to-text` |

静态扫描补充：ESLint 9（`no-undef` / 重复键 / 不可达代码 / 重复声明 / 常量赋值 / 危险 promise executor 等规则）扫描后端、前端（排除 vendor）、AI 引擎、脚本；修复后 `no-undef = 0`、无 error；全量 `node --check` 通过。生产最近 24h 日志无 error/failed/exception。

## 2. 自动化测试

- integration 单测：**70/70 通过**（新增 `test/v1.5.test.js` 7 项，覆盖常量导出、空答案拒绝、计算题回读、文本解析、权限/角色隔离、时区、SW、学习进度重试/并发/切换账号/离线回传、版本统一）。
- AI 引擎单测：**12/12 通过**。
- `bash scripts/ci-studyflow.sh`：通过（语法检查 + 模块冒烟 + 单测）。

## 3. 生产部署与验证

- 部署前备份：`/opt/studyflow/backups/playedu-20261231-064833.sql.gz.enc`（55760 bytes）。
- 旧镜像保留：`studyflow-integration:v140-backup`、`studyflow-ai:v140-backup`；新镜像 commit 为 `studyflow-integration:0.2.0`、`studyflow-ai:0.2.0` 并 `--profile clamav --no-deps integration ai-engine` 重建。
- 容器内安装新依赖验证：`csv-parse 7.0.3`、`html-to-text 10.0.1`。
- `/api/health`：`{"ok":true,"service":"integration-hub","version":"1.5.0","schemaVersion":"3"}`。
- 数据库：`integration_schema_meta.schema_version = 3`；`integration_notification_pref` 主键 `(user_id, role)`；`integration_notification_state` 主键 `(user_id, role, notif_key)`。
- `/api/app/version`：web 1.5.0；Android 仍为已发布的 1.4.0 APK（壳层未改动）。
- 静态缓存头：`/`、`/sw.js` 为 `no-cache`；`/vendor/eventsource-parser/index.js` 为 `public, max-age=604800, stale-while-revalidate=86400`。
- 巡检：`/opt/studyflow/scripts/studyflow-healthcheck.sh` 默认 `EXPECT_VERSION=1.5.0`、`EXPECT_SCHEMA=3`，执行结果 `fail=0 disk=39%`。
- 部署源码与版本文件同步回 `/opt/studyflow/repo`，临时 staging 目录已清理。

### 生产真实接口回归（curl，验收数据已清理）

| 检查 | 结果 |
| --- | --- |
| 学员同角色私信会话 `GET /api/messages/thread?role=student&id=2` | 403「只能查看同班级师生的私信」 |
| 学员向同角色发私信 `POST /api/messages/send` | 403「只能给同班级的师生发送私信」 |
| 学员查看任课教师会话 `GET /api/messages/thread?role=teacher&id=1` | 200，返回既有会话 |
| 学员课程问答 `GET /api/courses/tc-1/questions`（本班课程） | 200，正常返回问答 |
| 教师/学员 `GET /api/push/status`、`/api/settings/email-pref`、`/api/notifications` | 均 200，角色隔离后正常 |
| 教师设置作业延期 `deadline=2027-02-01T21:30` | 落库/返回 `2027-02-01 21:30:00`（不再偏移 8 小时）；随后 DELETE 清理，恢复原状态 |
| 教师导入含换行题干与计算题 `3.14\|0.02` 的 CSV | `imported:1 failed:0`，列表返回题干含换行、答案 `3.14`、容差 `0.02`；随后 DELETE 清理 |

### Playwright 真实浏览器检查（Chromium）

- 仓内冒烟 `scripts/e2e-studyflow.py`：**12/12 PASS**（guest / student / student-mobile / teacher，无 pageerror、无 5xx、无横向溢出）。
- v1.5 专项：
  - Service Worker `studyflow-v1.5.0-1` 已激活，缓存 61 项，包含 `/app.js`、`/vendor/eventsource-parser/index.js`、`/vendor/eventsource-parser/parse.js`。
  - 学员 `#/messages` 正常渲染「任课教师」联系人，无 pageerror、无 5xx（仅登录前 `/api/auth/me` 的预期 401 控制台记录）。

## 4. 边界与未纳入本轮的内容

- `integration/server/src/index.js` 仍为约 9200 行大文件，本轮继续修复缺陷但未做路由域拆分（拆分会改变大量行号与回归面，需独立计划）。
- 旧版 BIFF `.xls` 不引入额外解析库（避免高 CVE 风险依赖），明确提示转为 `.xlsx`。
- 直播 HLS / 回放 FLV 的生产播放仍受“当前无进行中直播/新录制回放”限制，未做真实播放验收；相关代码语法与页面冒烟通过。
- Android APK 仍为 1.4.0（网页端 1.5.0 与旧壳层兼容）；iOS 无 IPA、安卓无原生离线下载/推送、微信通知无凭据，延续 v1.3.0 边界。
- `scripts/` 中 Playwright 验收脚本为本地环境脚本，不在 CI 内运行。
