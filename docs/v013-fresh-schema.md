# v0.1.3 全新 schema 重建、旧兼容彻底清理与全站补丁

日期：2026-12-26 · 版本：v0.1.3（常规语义化补丁版本）

## 1. 本轮原则

按「全部刷成新的，旧的就不要兼容」执行：

- **不再保留旧库迁移 / 回填 / ALTER 补列**：只支持全新数据库结构；旧结构启动时直接报错并要求重建，不做静默兼容。
- **不再保留旧 API 请求形态**：只接受当前唯一契约。
- **清理旧品牌与旧入口**：仓库 / compose / 默认密钥 / 本地服务统一使用 `studyflow` / 学习不通，不再保留 `xuexitong` 兼容名。
- **把缺口补成完整策略**：除删除兼容代码外，补上结构版本守卫、生产密钥校验、API 404 / JSON 错误处理、优雅退出与任务点字段统一。

## 2. 数据库：全新 schema，零迁移代码

- `ensureSchema()` 中原有的 `information_schema` 检查、`addCol`、`ALTER TABLE`、旧客观题分数回填、旧测验答卷回填等约 70 行旧版迁移逻辑 **全部删除**。
- 所有历史补列（签到方式 / 手势 / 定位字段、签到记录方式 / 坐标 / 距离、投票匿名、讨论置顶 / 精华、测验多次作答 / 选项乱序、考试作答次数 / 切屏次数、题库知识点 / 难度、编程题结果列等）全部 **合并进 CREATE TABLE 最终定义**。
- 新增 `integration_schema_meta` 表与 `SCHEMA_VERSION = '1'`：
  - 空库启动自动创建 32 张 `integration_*` 表 + `learn_event`（共 33 张），并写入 `schema_version=1`；
  - 若检测到已有 `integration_class` 但缺少 `integration_schema_meta`（旧库特征），启动直接抛出中文错误并退出；
  - 版本不一致同样拒绝启动。
- `GET /api/health` 增加 `schemaVersion`。
- **本地库已实际重建**：先备份现有 `integration_*` / `learn_event` 数据（32 张表、1223 行）到 `.local/backup/pre_v013_integration_data.json`，随后 `DROP TABLE` 全部旧表，由新代码以全新 DDL 重建，再导入 1223 行演示数据；校验所有新列存在、计数与基线一致（班级 1、任务点 6、题库 4、测验 2、作业 2、考试 1、提交 2、AI 会话 0、schema_meta 1）。

## 3. 删除的旧兼容分支

| 旧兼容分支 | 处理 |
|---|---|
| `loadQuizAttempts` 在 `integration_quiz_attempt` 为空时回退读取 `integration_quiz_submission` 旧数据 | 删除回退，只读全新作答明细表 |
| 教师阅卷 `POST /api/teacher/exams/:id/grade` 兼容旧 `{ userId, scores }` | 删除；现在必须传 `attemptId`，缺失或非法返回 400「缺少作答记录 attemptId」 |
| 任务点 `isTaskPointDone` 同时接受 `source_id / sourceId`、`course_id / courseId` 双字段名 | 删除双读；`listClassTaskPoints` 直接构造规范 camelCase 对象后传入 |
| 静态 SPA 兼容 `/login`、`/student`、`/teacher`、`/assistant`、`/class/*` 路径 | 删除；仅保留全新 hash 路由入口 `/`，其余返回 404 |
| 旧 `xuexitong` 命名：compose 项目名、默认 session 密钥、S3 临时目录、README 根目录名、示例密钥 | 全部改为 `studyflow` / `studyflow-*`（本地工作目录同步更名为 `studyflow`） |

## 4. 补丁与完整策略

- **生产密钥守卫**：`NODE_ENV=production` 时若 `SESSION_SECRET` 未设置或命中 `change-me` / `local-secret` 示例值，服务拒绝启动；`deploy/docker-compose.yml` 改为 `${INTEGRATION_SESSION_SECRET:?set ...}` 强制填写，`.env.example` 给明确注释。
- **API 错误契约**：未匹配的 `/api/*` 统一返回 JSON `404 { error: '接口不存在' }`；非法 JSON 返回 `400 { error: '请求内容不是合法的 JSON' }`；超过 1MB 限制返回 `413 { error: '请求内容过大' }`（不再落到 HTML 错误页或泄露解析异常）。
- **优雅退出**：hub 监听 `SIGTERM / SIGINT`，停止接收新连接后关闭 MySQL 连接池再退出，10 秒兜底退出；与引擎原有退出逻辑一致。
- **健康检查**：`/api/health` 增加 `schemaVersion`，继续返回版本、班级数、代码沙箱语言可用性与当前时间。
- **部署静态预检**：compose 密钥强制项与 `.env.example` 已同步，`scripts/verify-docker-deploy.py` 通过。

## 5. 验收结果

- **全新空库安装**：临时库 `playedu_tmp_fresh` 启动成功，创建 33 张表，`schema_version=1`，health 返回 `schemaVersion: "1"`。
- **旧库拒绝**：临时库只放旧式 `integration_class`、无 `integration_schema_meta`，启动以 exit 1 退出并打印「检测到旧版 integration_* 数据表结构…请先备份并清空…」。
- **生产密钥校验**：`NODE_ENV=production` 且未设置/示例密钥时启动失败并给出明确中文错误；设置强随机 `SESSION_SECRET` 后正常启动。
- **本地重建数据**：1223 行导入成功，32 张 integration 表 + learn_event，基线计数一致，新增列逐表校验通过。
- **接口契约**：`GET /api/does-not-exist` → 404 JSON；非法 JSON → 400 JSON；旧路径 `/login` → 404；教师阅卷缺 `attemptId` → 400。
- **功能回归**：桌面 1440×960 + 手机 390×844 教师 / 学员页面巡检、五条 CSV 导出、AI 助手真实免费模型流式回答、引擎单测 12 / 12、gzip 与登录限流全部通过；演示数据恢复基线。

## 6. 破坏性变更提示

- 升级必须使用全新数据库结构：旧部署需先备份演示 / 业务数据，清空 `integration_*` 与 `learn_event` 后由新版本重建（或按新 DDL 迁移数据后手工标记 `integration_schema_meta.schema_version=1`）；不再提供自动迁移。
- 教师阅卷客户端必须传 `attemptId`，旧的 `userId` 载荷会被 400 拒绝。
- 生产环境 `INTEGRATION_SESSION_SECRET` 必填且不能使用示例值。
- 无新增第三方依赖、无环境变量新增（仅强化必填校验）、无 API 成功路径字段删改。