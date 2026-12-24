# v0.0.11 验收记录 · 作业附件：教师参考附件、学员提交附件、重交替换与下载鉴权

- 日期：2026-12-24
- 范围：`integration/server/src/index.js`、`integration/server/package.json`、`integration/web/app.js`、`integration/web/app.css`、`integration/server/Dockerfile`、`deploy/docker-compose.yml`、`.gitignore`
- 基线：`v0.0.10`（随堂测验 2.0 / 班级题库 / 随机抽题 / 选项乱序 / 多次取最高）

## 1. 本轮新增能力

### 1.1 教师发布作业可携带参考附件

- 教师班级页「发布作业」弹窗新增「作业附件（选填）」：`<input type="file" multiple accept="...">` + 实时已选列表（类型标签 `PDF / DOC / XLS / PPT / IMG / ZIP / TXT / FILE`、文件名、大小）。
- 提交方式自动切换：未选择附件时沿用 JSON `POST /api/teacher/classes/:id/homeworks`（旧接口完全兼容）；选择附件时改发 `multipart/form-data`，文本字段仍为 `title / courseId / passScore / deadline / content`，文件字段为 `files`（最多 3 个）。
- 服务端使用 `multer` 内存存储 + 统一校验：
  - 单次最多 **3** 个附件；单个 **≤10MB**、合计 **≤20MB**；
  - 拒绝空文件；
  - 扩展名白名单：`.pdf .doc .docx .xls .xlsx .ppt .pptx .txt .md .csv .zip .rar .7z .png .jpg .jpeg .webp .gif`；`.exe`、`.html`、`.svg` 等可执行 / 脚本类型一律 400（中文报错：`不支持的文件类型：xxx（支持 PDF / Office / 文本 / 压缩包 / 图片）`）；
  - 中文文件名按 latin1 → UTF-8 还原（解决 multipart 文件名乱码），清洗路径字符并限长 120 字符（保留扩展名）。
- 发布成功后返回 `homework.attachments[]`（`id / name / mime / size / uploadedAt`）；`homework_create` 事件 payload 增加 `attachmentCount`。
- 学员班级页作业行、学员作业详情「作业要求」卡片、教师批改弹窗均展示参考附件 chips（可点击下载）。教师班级页作业行显示「作业附件 N」。

### 1.2 学员提交附件与重交语义

- 学员作业页（`#/student/homework/:id`）在「填写作业内容 / 修改作业内容」表单中新增「作答附件（选填）」：文件选择器 + 已选列表；支持：
  - 文字 + 附件提交；
  - 仅附件提交（文字可为空）；
  - 至少填写文字或上传附件之一，否则前端与后端均返回 `请填写作答内容或上传附件`；
  - 文字 ≤5000 字；附件限制与教师参考附件一致。
- 提交接口 `POST /api/student/homeworks/:id/submit` 兼容两种请求：
  - JSON `{ content }`（无文件，仅文字）；
  - `multipart/form-data`（字段 `content` + 文件 `files`）；前端在 `files.length > 0` 时走 `FormData`，否则走 JSON。
- 重交（截止前且未批改）语义：
  - **只改文字 / 不选新附件**：保留原提交附件（ID 不变、磁盘文件保留），仅更新文字与提交时间；
  - **选择新附件**：整体替换旧附件——新附件写入成功后再删除旧 `integration_file` 记录与旧磁盘文件；旧下载地址返回 404；
  - 旧附件替换失败时不会丢失旧数据（先写新文件与记录，后清理旧记录）。
- 提交后表单切换为重交模式：回填上次文字、展示「上次提交的附件」chips，并提示「选择新附件后将替换上面的附件；不选择则保留原附件。」；`homework_submit` 事件 payload 增加 `attachmentCount`。
- 批改后锁定：`canSubmit=false`，学员不可再提交 / 替换附件；「我的提交」卡片继续展示提交文字与附件并允许下载；页面提示「作业已批改，不能再修改」。

### 1.3 下载鉴权与存储隔离

- 新增 `GET /api/files/:id`（需登录）：
  - 教师：仅可下载**自己班级**的附件（`classOwnedBy` 校验，非本班 403）；
  - 学员：须为该附件所属班级成员，且附件须为教师参考附件（`kind=homework_ref`）或自己的提交附件（`user_id === 当前用户`）；同班同学提交附件与非本班附件返回 403；
  - 未登录 401；附件记录不存在 / ID 非法 404；磁盘文件缺失 404（`附件文件不存在或已被清理`）；
  - 响应头：`Content-Disposition: attachment`（中文原文件名 RFC 5987 编码）、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`；以 `res.download` 强制下载，不内联渲染。
- 存储表 `integration_file`（第 24 张 `integration_*` 表）：
  - `id、class_id、homework_id、uploader_role(teacher/student)、uploader_id、user_id NULL（学员附件归属人；教师参考附件为 NULL）、kind(homework_ref/homework_submission)、original_name、mime_type、size、storage_name UNIQUE、created_at`；
  - 索引 `(homework_id, kind)` 与 `(homework_id, user_id)`；
  - 文件本体使用 32 位随机 hex 名称落盘到 `UPLOAD_DIR`（默认 `integration/server/uploads`；Docker compose 固定 `/data/uploads` 并挂载 `integration-uploads` 命名卷），原文件名只存数据库，磁盘不暴露原文件名；写盘使用 `flag:'wx'` 防覆盖。
- 失败清理：落盘或写库失败时删除已写文件与已插入记录；非法上传（空文件 / 超限 / 非法类型 / 字段错误 / 多文件）在写作业之前校验，不会残留作业、任务点或文件。

### 1.4 教师批改弹窗

- 「批改 / 查看」弹窗顶部展示作业要求与「老师附件（学员可见）」chips。
- 每个学员提交条目展示：
  - 文字内容；若文字为空则显示占位「未填写文字内容，仅提交附件。」；
  - 「学员附件 · 点击下载」chips（文件名、大小、下载）；
  - 分数输入框、评语输入框与保存按钮；批改后仍可下载。
- 教师班级页作业列表显示「作业附件 N」。

### 1.5 兼容、删除与清理

- 旧 JSON 发布作业 / 提交作业接口保持 100% 兼容（旧作业 `attachments` 返回 `[]` 而非缺失）。
- 删除无提交作业（`DELETE /api/teacher/homeworks/:id`）：先查询并清理该作业的全部 `integration_file`（参考附件）及磁盘文件，再删除作业与任务点；已有学员提交仍禁止删除（400）。
- 重交替换、删除作业会同步删除磁盘文件；`integration/server/uploads/` 已加入 `.gitignore`，不入 Git 仓库。
- Docker：`integration/server/Dockerfile` 增加 `ENV UPLOAD_DIR=/data/uploads`；`deploy/docker-compose.yml` 的 `integration` 服务增加 `UPLOAD_DIR: /data/uploads` 与 `integration-uploads:/data/uploads` 命名卷，重建容器不丢附件。

### 1.6 验收中修复

- **学员作业表单提交栏吸底遮挡（截图检查发现）**：原 `.quiz-submit-bar` 继承随堂测验的 `position: sticky; bottom: 12px`，作业表单加入附件选择器后，吸底栏在长表单中遮挡 textarea / 附件区域，full-page 截图中栏体落在表单中部。已新增 `.quiz-submit-bar.hw-submit-bar { position: static; margin-top: 12px; }`（随堂测验仍保留吸底行为），作业提交栏回归文档流，不再遮挡作答附件与「上次提交的附件」。已重新跑完端到端测试并更新全部受影响截图。
- **多文件超限报错不准确（API 验收发现）**：`multer` 对第 4 个 `files` 字段可能抛 `LIMIT_UNEXPECTED_FILE`，原先统一提示「附件字段不正确」；已按 `err.field === 'files'` 返回「最多上传 3 个附件」，非 `files` 字段才提示字段错误。

## 2. 数据与接口变更

### 2.1 数据表（新增 1 张，共 24 张 `integration_*` + `learn_event`）

- `integration_file`（v0.0.11 作业附件元数据）：字段见 1.3；启动时 `CREATE TABLE IF NOT EXISTS` 自动建表；服务启动时同步 `fs.mkdirSync(UPLOAD_DIR, { recursive: true })`。
- 现有表无结构变更：`integration_homework` / `integration_homework_submission` 仍存作业与提交文字 / 成绩 / 评语；附件关系通过 `integration_file.homework_id / user_id` 关联。

### 2.2 接口

| 方法 | 路径 | 角色 | 说明 |
|---|---|---|---|
| GET | `/api/files/:id` | 已登录 | 附件下载（鉴权矩阵见 1.3；强制 attachment；中文文件名；nosniff + private/no-store） |
| POST | `/api/teacher/classes/:id/homeworks` | 教师 | 兼容 JSON 与 multipart；multipart 文本字段 `title / courseId / passScore / deadline / content` + 文件字段 `files`（≤3）；返回 `homework.attachments[]` |
| GET | `/api/teacher/classes/:id` | 教师 | 作业增加 `attachments[]`；每个学员提交增加 `attachments[]` |
| DELETE | `/api/teacher/homeworks/:id` | 教师 | 无提交时清理参考附件记录与磁盘文件 |
| GET | `/api/student/classes/:id` | 学员 | 作业行增加 `attachments[]`（教师参考）与 `my.attachments[]`（我的附件，未提交为 `[]`） |
| GET | `/api/student/homeworks/:id` | 学员 | 返回 `homework.attachments[]` 与已提交时的 `my.attachments[]` |
| POST | `/api/student/homeworks/:id/submit` | 学员 | 兼容 JSON `{content}` 与 multipart `content + files`；文字与附件至少一项；重交不传 `files` 保留原附件，传 `files` 整体替换并清理旧文件；返回 `attachments[]` |

### 2.3 事件

- `homework_create`、`homework_submit` 的 `payload.attachmentCount` 记录本次附件数量；前端动态文案在数量 > 0 时追加「（含 N 个附件）」。
- 其余事件（`homework_grade / homework_close / homework_reopen / homework_delete`）保持不变。

## 3. 演示数据（班级 id 10「2026 秋季 Python 1 班」）

- 新增作业 id 17「Python 函数与文件操作实验（含附件）」（课程 1、及格线 60、截止 2026-12-31 23:59）：
  - 教师参考附件 2 个：`实验四_函数与文件操作_指导书.pdf`（3.9 KB）、`实验报告模板.docx`（36 KB）；文件内容由 reportlab / python-docx 生成真实可读文档；
  - 张三（uid 1）：提交文字 + `张三_实验四实验报告.docx`（37 KB）+ `张三_运行结果截图.png`（34 KB），已批改 90 分并写评语；
  - 李四（uid 2）：仅附件提交 `李四_实验四代码.zip`（644 B，内容含 `wordfreq.py`、`scores.csv`、`README.txt`），文字为空，待批改（用于展示「未填写文字内容，仅提交附件。」占位）；
  - 王五（uid 3）：未提交，用于展示未提交学员的作业表单与已选附件列表。
- 保留旧作业 id 4「用循环打印九九乘法表」及其历史提交 / 批改记录，验证旧数据完全兼容（`attachments=[]` 正常显示）。
- 演示班附件共 5 条 `integration_file` 记录（2 参考 + 2 张三 + 1 李四），落盘文件 5 个；不含临时测试数据。

## 4. 验收结果

### 4.1 API 验收（156 项断言全部通过）

覆盖：
- 旧 JSON 发布 / 学员读取 / 删除兼容；multipart 发布 2 个中文名参考附件（DB `kind=homework_ref`、`uploader_role=teacher`、`user_id=NULL`、存储名 32 位随机、磁盘文件存在、教师班级详情与学员详情 / 班级列表返回附件、任务点生成、`homework_create.attachmentCount=2`）；
- 下载鉴权与响应头：本班学员下载参考附件字节一致、同班其他学员可下载、未入班学员 403、未登录 401、不存在 / 非法 ID 404、`Content-Disposition` 含 `attachment` 与 `filename*=UTF-8`、`X-Content-Type-Options: nosniff`、`Cache-Control: private, no-store`；
- 上传校验：空标题、`.exe/.html/.svg`、空文件、超 10MB（10MB+1 字节）、超 3 个、总大小超 20MB（3×8MB）、错误字段名（`file`）全部 400 且报错中文准确；失败后无作业 / 文件 / 任务点残留；边界值 3 个附件合计恰好 20MB 允许发布；学员提交同样执行全部校验；空内容无附件 400；
- 学员提交：仅文字 JSON、文字 + 2 个中文附件 multipart、仅附件提交（李四 zip，`content=''`）；学员仅能下载自己的附件（同班他人 403、未入班 403）、教师可下载本班学员附件；教师班级详情提交条目带附件列表、未提交学员不显示附件；
- 重交语义：只改文字（JSON 或 multipart 仅文本字段）保留原附件 ID 与磁盘文件；选择新附件后替换为新 ID、旧数据库记录与磁盘文件删除、旧下载地址 404、新附件下载字节一致；超 5000 字 400；
- 跨班隔离：B 班教师附件 B 班学员可下载、A 班学员与未入班学员 403、跨班提交 403、学员调用发布 / 删除 / 批改教师接口 403；
- 删除与批改：删除无提交作业清理参考附件记录与文件（下载 404）；有提交作业删除 400 且附件保留；批改后成绩 / 及格状态 / 附件仍可下载、再次提交（JSON 与 multipart）均 400「作业已批改，不能修改」；结束 / 重新开放作业附件仍可读；`homework_submit.attachmentCount` 事件记录正确；清理后 `integration_file` 无临时记录、`uploads` 无临时文件、`integration_*` 表总数 24。

### 4.2 浏览器端到端验收（Playwright 57 项检查全部通过）

- 教师 UI：发布弹窗选择 4 个文件被前端拦截（弹窗保持打开）、`.exe` 被拦截、有效 2 个附件展示文件名与大小、发布成功 toast「已发布（含 2 个附件）」、作业列表显示「作业附件 2」；
- 学员 UI：作业列表显示「作业附件 2」；详情展示 2 个教师附件；点击教师附件触发真实浏览器下载（文件名 `实验指导书.pdf`，字节与原文件一致）；空提交被拦截；4 个附件 / `.exe` / 空文件分别被前端拦截并出现中文 toast；文字 + 2 附件提交成功 toast「作业提交成功（含 2 个附件）」，表单切换为重交模式并回填文字与「上次提交的附件」；下载自己的附件字节一致；只改文字重交保留原 2 个附件；选 1 个新附件重交后替换为 1 个（旧附件从页面消失、旧下载地址 404、新附件可下载且内容正确）；重交替换提示文案正确；李四仅附件提交成功；
- 教师批改 UI：批改弹窗标题正确、共 4 个 chip（2 参考 + 张三 1 + 李四 1）；张三行显示最新文字与附件、李四行显示仅附件占位与 zip；教师下载学员附件字节一致；批改张三 95 分（及格，任务点完成）、李四 55 分（未及格）；列表更新「已交 2/2 · 已批改 2」；批改后张三页面显示 95 分已及格且无表单、仍可下载自己的附件；李四显示 55 分未及格并锁定表单；API 复核成绩 / 附件 / 事件；临时班附件记录恰为 4 条（教师 2 + 张三 1 + 李四 1）；
- 演示班只读复核：教师作业列表「作业附件 2 · 已交 2/3 · 已批改 1」；批改弹窗 5 个附件 chip（教师 2 + 张三 2 + 李四 1）；张三显示已及格 90 分与报告 / 截图；李四显示仅附件占位与 zip；学员列表显示「作业附件 2 · 我的附件 2 · 已及格」；李四重交表单显示上次 zip 附件；王五未提交表单不显示上次附件并可选择 2 个文件；
- 移动端 390px：学员作业页 `scrollWidth 390 <= innerWidth 390`，附件 chips 边界 `[37,353]` 不超视口；教师批改弹窗 `scrollWidth 348 <= clientWidth 348`，左右边界 `[20,370]`；
- 全流程 `pageerror` 为空、无 5xx 响应；临时测试班级清理后仅保留演示班 10，`integration_file` 5 条且 `uploads/` 目录恰好 5 个文件与数据库一一对应。

### 4.3 回归

- v0.0.10 API 测试 156 项断言重新运行全部通过（题库 / 多题型测验 / 选项乱序 / 多次取最高 / 旧测验兼容未受影响）。
- 演示班旧作业 id 4 与旧测验 id 25 / 题库 id 66–69 保持不变；演示班学生与教师账号均可正常登录。

## 5. 截图清单（`docs/screenshots/hub-v11-*.png`，12 张）

| 文件 | 内容 |
|---|---|
| `hub-v11-teacher-homework-builder.png` | 教师「发布作业」弹窗：作业要求 + 作业附件选择器，已选 PDF / DOCX 两个附件（含类型标签、文件名、大小） |
| `hub-v11-teacher-homework-list.png` | 教师班级页作业卡片：演示作业显示「作业附件 2 · 已交 2/3 · 已批改 1」，旧作业保持兼容 |
| `hub-v11-teacher-grader-attachments.png` | 教师批改弹窗：作业要求、2 个「老师附件（学员可见）」chips、张三已批改 90 分与 2 个「学员附件」chips、评分 / 评语输入 |
| `hub-v11-teacher-grader-attachment-only.png` | 教师批改弹窗李四条目：仅附件提交占位「未填写文字内容，仅提交附件。」+ `李四_实验四代码.zip` 下载 chip |
| `hub-v11-student-class-homework.png` | 学员班级页作业列表：演示作业行显示「作业附件 2 · 我的附件 2 · 我的成绩 90 分」与「已及格」 |
| `hub-v11-student-homework-detail.png` | 学员张三已批改作业详情：作业要求 + 2 个教师附件；90 分已及格与教师评语；「我的提交」文字 + 2 个附件 chips |
| `hub-v11-student-homework-form.png` | 学员王五未提交作业表单：作业要求 + 教师附件；填写文字；附件选择器已选指导书与模板（类型 / 文件名 / 大小） |
| `hub-v11-student-resubmit.png` | 学员李四待批改重交页面：作业要求 + 2 个教师附件；「修改作业内容」；「上次提交的附件」zip chip 与替换规则提示 |
| `hub-v11-student-upload-error.png` | 学员选择 4 个附件点击提交：已选 4 个文件列表 + red toast「最多上传 3 个附件」 |
| `hub-v11-student-submit-success.png` | 学员提交 2 个附件成功：表单重交模式回填文字与「上次提交的附件」2 个 chips + green toast「作业提交成功（含 2 个附件）」 |
| `hub-v11-mobile-student-homework.png` | 390px 手机端学员作业详情：标题、作业要求、2 个教师附件 chips 全部在视口内 |
| `hub-v11-mobile-teacher-grader.png` | 390px 手机端教师批改弹窗：教师附件与张三提交附件 chips 无横向溢出 |

## 6. 边界与后续

- 本轮定位为「小附件本地落盘」：最多 3 个、单个 ≤10MB、合计 ≤20MB，足以覆盖实验报告 / 代码包 / 截图等课堂作业场景；未做对象存储、断点续传、杀毒扫描、在线预览与配额统计。若后续面向大文件或多实例部署，应把文件本体迁移到 S3 / RustFS，并保留 `integration_file` 元数据表与同样的下载鉴权口径。
- 附件白名单按扩展名拦截，未解析文件内容做魔数校验；下载一律 `attachment` 强制下载 + `nosniff`，不提供内联预览，降低 XSS 风险。若需在线预览，可后续接入 kkFileView（只对允许类型开放）。
- 教师发布后暂不支持追加 / 替换参考附件（需删除重建，且已有提交不可删除）；后续可补「作业附件管理」与批量评分 / 批量导出。
- 当前演示班附件共 5 条记录，本地 `integration/server/uploads/` 已被 `.gitignore` 忽略（不入库）；Docker 使用命名卷 `integration-uploads`。部署备份需同时覆盖 MySQL 与上传目录。

## 7. 版本与交付

- 版本号：`v0.0.11`（`0.0.x` 三段式小迭代）；提交信息：`feat(integration): 作业附件上传、重交替换与下载鉴权 (v0.0.11)`；Git tag：`v0.0.11`。
- 新增依赖：`multer@^2.5.0`（MIT）。
- 实测入口：`http://portal.study.localhost:8088`（网关），API 健康检查 `http://127.0.0.1:9705/api/health`。
- 验收文档：本文件；接口细节见 `integration/README.md`；部署与 FAQ 见 `docs/runbook.md`。
