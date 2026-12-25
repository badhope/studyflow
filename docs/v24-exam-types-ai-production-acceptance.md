# v0.0.24 正式考试新题型、教师 AI 动作扩展与生产化配置验收记录

日期：2026-12-25

## 目标

把路线图里「更多题型」「更多教师动作类型」「生产化」「部署预检」四块向前收口：

1. 正式考试与班级题库支持**填空题 / 计算题 / 编程题**；
2. 教师 AI 助手支持**批量评语模板**与**按老师自己写的题目生成小测草稿**；
3. 生产化：SurveyKing 改用 MySQL、生产 HTTPS / 域名模板、AES-256 加密备份脚本；
4. Docker 部署静态预检与本地等价实测；Docker 运行时（compose up）受本机无 Docker 限制，未假称实测。

## 一、正式考试新题型（填空 / 计算 / 编程）

### 题型与口径

| 题型 | 来源 | 判分 | 规则 |
|---|---|---|---|
| `fill` 填空题 | 题库 / 手动出题 | 本地自动 | 1–5 个可接受答案，忽略大小写与多余空格；命中任一即得分 |
| `calc` 计算题 | 题库 / 手动出题 | 本地自动 | 填写数值答案，`|学员答案 - 正确答案| <= 允许误差` 即得分；误差默认 `0.01`，可设 0–1000000 |
| `code` 编程题 | 题库 / 手动出题 | 教师人工阅卷 | 学员提交代码文本（≤5000 字），教师逐题打分（可多次改分），批改后公布参考答案 |

保留原有 `single / multiple / judge / subjective`。SurveyKing 只负责 `single / multiple / judge`；`fill / calc` 在本地判分后并入客观分；`code / subjective` 在本地人工阅卷后并入主观分。没有 SurveyKing 客观题的考试（含全简答、全编程、填空计算组合）完全本地托管，`projectId=null`。

### 后端

- `QUESTION_TYPES` 扩展为 `single / multiple / judge / fill / calc / code`；题库表沿用现有 `options / answer` JSON 字段存储：
  - 填空：`answer` JSON 存可接受答案数组；
  - 计算：`answer` JSON 存 `{ value, tolerance }`；
  - 编程：`answer` 存参考答案字符串；
  - `mapQuestionBankRow` 兼容解析数组 / 对象 / 字符串并回读为 `acceptedAnswers / answer / tolerance / referenceAnswer`。
- 题库 `normalizeQuestionItem` 支持新题型校验：填空至少 1 个、最多 5 个可接受答案；计算必须为有限数值且误差合法；编程参考答案 ≤2000 字。
- 正式考试 `normalizeExamQuestions` 支持 7 种题型；`mapExam` 新增 `fillCount / calcCount / codeCount / manualCount`，保留 `subjectiveCount`；`publicExamQuestions` 只对计算题下发 `tolerance`，不泄露答案 / 参考答案。
- 交卷 `POST /api/student/exams/:id/submit`：填空 / 计算本地判分并写入 `detail_json`；编程与简答记为 `null` 待批改；`objectiveScore = SurveyKing 客观分 + 本地填空计算分`；`pendingGrade = 含简答或编程`。
- 复盘 `buildExamReview`：填空 / 计算返回 `myText / referenceAnswer / gotScore / correct`；编程与简答共用人工阅卷分支，批改前不透出参考答案。
- 阅卷 `POST /api/teacher/exams/:id/grade` 支持简答与编程，逐题校验 0–满分，重算 `subjective_score / score / passed` 并回写任务点。
- 薄弱知识点趋势 `collectKpSamples` 现在纳入填空 / 计算与已批改编程题（待批改 `pending` 跳过）。
- 错题本仍只收 `single / multiple / judge` 选择题；填空 / 计算 / 编程错题不混入选择题错题本。
- 随堂测验仍只收 `single / multiple / judge`；题库随机抽题自动忽略新题型，题库选择题不足时给出中文提示。

### 前端

- 班级题库编辑器：题型下拉新增填空 / 计算 / 编程，分别提供可接受答案（`|` 分隔）、数值答案 + 允许误差、参考答案文本域；题库列表与统计展示六类题型及新答案摘要。
- 新建正式考试：手动题与从题库选题支持新题型；预填 `acceptedAnswers / tolerance / referenceAnswer`；随机抽题仍只对单选 / 多选 / 判断；提示文案说明 SurveyKing、本地自动判分与人工阅卷分工。
- 学员考试：考前须知列出实际题型与人工阅卷数量；作答页为填空 / 计算提供大输入框（计算题提示允许误差），为编程提供等宽字体大文本域；交卷前校验必填；成绩单复盘区分自动判分与人工阅卷。
- 教师阅卷：识别编程题；逐题标签显示实际题型；试卷与标准答案展示新题型参考答案；批量保存时提示「请填写全部主观题得分」。
- 手机 390px：题库、建卷、作答、待批改成绩单、阅卷弹窗均无横向溢出。

### 验收

- 专项 API `/tmp/api_v24.py` 中题型相关断言全部通过：题库新题型 CRUD 与非法输入、随堂测验拒绝新题型与抽题过滤、仅新题型考试本地托管、作答前不泄答案、大小写 / 空格 / 误差容错、编程待批改与人工阅卷回写、复盘、错题本排除、成绩 CSV。
- Playwright E2E `/tmp/e2e_v24.py` 桌面 + 手机 20 / 20 通过。

## 二、教师 AI 动作扩展

### 批量评语模板

指令示例：

```
把作业《Python 函数与文件操作实验（含附件）》待批改的提交统一打 86 分，
评语模板：{name}同学，本次作业得分 {score} 分，请对照《{title}》的参考答案再检查一遍。
```

- 支持变量：`{name}` / `{姓名}`、`{score}` / `{分数}`、`{title}` / `{作业}`；
- 与固定评语区分：出现「评语模板」时写入 `commentTemplate`，不再把模板前缀当固定评语；
- 提案摘要与明细展示模板与变量说明；**仍必须教师点击「确认执行」后才写库**；
- 执行时按每位学员的姓名 / 分数 / 作业名渲染个性化评语并逐条更新；固定评语批量批改行为保持不变。

### 自定义出题

教师可直接写题目，由平台确定性解析后生成小测草稿提案（仍需确认才建草稿）：

```
帮我出一份随堂测验草稿，标题《函数与循环小测》，题目：
1. 单选：for i in range(3) 执行几次？ A. 2 次 B. 3 次 C. 4 次 D. 0 次 答案：B 解析：range(3) 共 3 次
2. 判断：break 可以跳出循环。答案：正确
3. 多选：哪些是可变类型？ A. 列表 B. 字典 C. 元组 D. 字符串 答案：AB
```

- 按行解析 `1. 单选/多选/判断：题干 A. 选项 B. 选项 答案：X 解析：…`；
- 支持单选、多选、判断；填空题 / 计算 / 编程 / 简答提示到正式考试出题；
- 规则（标题 / 作答次数 / 选项乱序 / 及格线）从「题目：」之前的指令解析，避免把选项里的「3 次」误判为作答次数；
- 格式错误时不生成动作提案，助手说明原因并给出格式示例；
- 生成草稿为未开放状态，确认后可在班级页「重新开放」。

### 验收

- 真实免费模型池实测：评语模板提案生成 → 确认执行 → 李四评语按模板渲染（`李四同学，本次作业得分 86 分，请对照《…》的参考答案再检查一遍。`）；
- 自定义出题提案生成 → 确认执行 → 草稿 3 题（单选 / 判断 / 多选）答案与解析正确、`status=closed`、作答次数默认 3 次取最高；
- 坏格式输入不生成提案；
- 引擎提示词与助手欢迎页同步说明新能力；引擎单测 12 / 12，版本对齐 `0.0.24`。

## 三、生产化配置与脚本

### SurveyKing 改用 MySQL

- 本地创建 `surveyking` 库并执行上游 `init-mysql.sql`（21 张表、默认管理员 `admin / 123456`）；
- 新增 `scripts/init-surveyking-mysql.py` 幂等初始化脚本；
- `scripts/run-surveyking-local.sh` 支持 `SURVEYKING_DB=mysql`（`DB_HOST/DB_PORT/DB_USER/DB_PASS/SURVEYKING_DB_NAME`）；
- 本地在 `1992` 端口以 MySQL 模式启动 SurveyKing，实测 `/api/system`、RSA 加密管理员登录、创建考试项目、删除项目全部成功；验证完成后停止 1992 实例，1991 的 H2 演示实例保持运行；
- `deploy/docker-compose.yml`：
  - `mysql` 挂载 `./mysql/init:/docker-entrypoint-initdb.d:ro`；
  - 新增 `deploy/mysql/init/20-surveyking.sql`（建库 + 建表 + 默认管理员）；
  - `surveyking` 依赖 healthy MySQL，使用 `SPRING_DATASOURCE_URL/USERNAME/PASSWORD/DRIVER_CLASS_NAME` 指向 `mysql:3306/surveyking`。

### HTTPS 与域名

- 新增生产模板 `deploy/nginx/prod.conf.template`：由 `SITE_DOMAIN` 渲染 `portal / study / h5 / admin / exam / preview / livekit / srs` 子站，80 自动 301 到 HTTPS，443 启用 TLS1.2/1.3 与 HSTS；
- `deploy/docker-compose.yml` 新增 `gateway-tls`（`tls` profile）：挂载模板到 `/etc/nginx/templates/default.conf.template` 与证书目录，暴露 80/443；
- `deploy/.env.example` 新增 `SITE_DOMAIN / TLS_CERT_DIR / TLS_HTTP_PORT / TLS_HTTPS_PORT`；`deploy/nginx/certs/README.md` 说明证书放置，证书目录不入库；
- 本地用自签证书对 `portal.study.localhost` 在 `127.0.0.1:8443` 启用 HTTPS，实测 `/api/health` 200 且带 `Strict-Transport-Security: max-age=31536000`；
- 生产模板经 `scripts/verify-docker-deploy.py` 渲染后通过本机 `nginx -t` 语法检查。

### 备份脚本

`scripts/backup-local.sh`：

- 使用 `mysqldump` 导出 `playedu`，存在 `surveyking` 时一并导出；
- 收集作业附件、`deploy/.env`、SurveyKing H2 旧文件、nginx 配置、`~/.config/studyflow/ai-pool.env`（存在时）与 `manifest.txt`；
- 使用 `tar.gz → openssl enc -aes-256-cbc -pbkdf2 -iter 200000` 加密，输出 `.tar.gz.enc` 与 `.sha256`，文件权限 600；
- 默认保留最近 7 份（仅清理 `studyflow-backup-*` 前缀）；
- 要求 `BACKUP_PASSPHRASE` 至少 8 位，未设置直接退出；本机测试用临时备份目录，未在仓库留存备份文件。

实测：

- 备份输出约 253 KB；`sha256sum -c` 通过；
- 解密后清单含 `playedu.sql`（422 KB）、`surveyking.sql`、5 个附件、配置文件与 `manifest.txt`；
- 将 `playedu.sql` 导入临时库 `playedu_restore_test` 成功：`integration_quiz=2`、`integration_wrong_removal=0`、`courses=2`，验证后删除临时库；
- 恢复命令（需设置口令）：
  `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in <backup>.tar.gz.enc | tar xzf -`

### Docker 静态预检与边界

`scripts/verify-docker-deploy.py` 预检结果全部通过：

- compose 服务齐全、MySQL 初始化挂载、SurveyKing MySQL 环境变量与健康依赖、`gateway-tls` profile/端口/模板挂载；
- 模板包含 `${SITE_DOMAIN}`、所有子站、443 SSL、HSTS、80→HTTPS 跳转；
- `.env.example` 与证书说明齐全；
- 渲染后的生产模板通过本地 `nginx -t`。

**未完成 / 环境限制**：本机没有 `docker` 命令与 Docker daemon（`docker --version` 不存在），因此无法在本轮真实执行 `docker compose up -d` 与容器内 kkFileView / SRS / LiveKit / RAGFlow / ruoyi-vue-pro 实测；也未绑定真实公网域名或签发 Let's Encrypt 证书。部署主机可执行：

```bash
docker compose -f deploy/docker-compose.yml --profile core --profile gateway config -q
docker compose -f deploy/docker-compose.yml --profile core --profile gateway up -d --build
# 生产 HTTPS（证书放 deploy/nginx/certs）
docker compose -f deploy/docker-compose.yml --profile core --profile tls up -d --build
```

## 四、验收总表

| 项目 | 结果 |
|---|---|
| 专项 API `/tmp/api_v24.py` | **42 / 42** 通过 |
| Playwright 桌面 1440×960 + 手机 390×844 E2E `/tmp/e2e_v24.py` | **20 / 20** 通过 |
| StudyFlow 引擎单测 | **12 / 12** 通过，版本对齐 `0.0.24`，免费池 62 / 62 可用 |
| SurveyKing MySQL 本地实测 | 建库 21 表、管理员登录、创建 / 删除考试项目成功 |
| 本地 HTTPS | 8443 自签证书 `/api/health` 200 + HSTS |
| 生产模板 | 渲染后 `nginx -t` 通过 |
| 备份脚本 | 加密 / 校验 / 解密 / 临时库恢复全部通过 |
| Docker 静态预检 | 全部通过；运行时因本机无 Docker 跳过 |
| 演示数据 | 恢复基线：测验 2、考试 1、题库 4、任务点 6、掌握 0、重练 0、移除 0、AI 会话 0、动作 0 |

## 五、截图

- `docs/screenshots/hub-v24-bank-new-types.png`：教师班级题库展示填空 / 计算 / 编程题
- `docs/screenshots/hub-v24-exam-builder-new-types.png`：新建正式考试从题库加入新题型
- `docs/screenshots/hub-v24-exam-intro.png`：学员考前须知列出新题型与人工阅卷说明
- `docs/screenshots/hub-v24-exam-answer.png`：学员作答编程 / 计算 / 填空题（桌面）
- `docs/screenshots/hub-v24-exam-result-pending.png`：交卷后填空计算自动判分、编程待批改
- `docs/screenshots/hub-v24-exam-grader-code.png`：教师阅卷弹窗批改编程题
- `docs/screenshots/hub-v24-exam-result-graded.png`：批改后学员成绩单与编程参考答案
- `docs/screenshots/hub-v24-mobile-exam-intro.png`：手机 390px 考前须知
- `docs/screenshots/hub-v24-mobile-exam-answer.png`：手机 390px 作答页
- `docs/screenshots/hub-v24-mobile-exam-result-pending.png`：手机 390px 待批改成绩单
- `docs/screenshots/hub-v24-mobile-grader-code.png`：手机 390px 教师阅卷

## 六、已知边界

- 随堂测验仍只支持单选 / 多选 / 判断；填空 / 计算 / 编程只在正式考试与题库中提供；
- 编程题是「提交代码文本 + 教师人工阅卷」，没有代码沙箱执行与自动用时 / 内存评测；
- 错题本与错题重练仍只覆盖选择题；填空 / 计算 / 编程不进入选择题错题本，但已批改结果会进入薄弱知识点趋势样本；
- 自定义出题小测草稿只支持单选 / 多选 / 判断；解析按固定行格式，不支持多行代码题干；
- 评语模板按 `{变量}` 直接替换，未做条件分支或按成绩自动分段；
- Docker compose 运行时与真实公网域名 / 正式证书需在部署主机补做；本机只完成静态预检、本地 MySQL、本地 HTTPS、加密备份与恢复实测。

## 七、涉及文件

- `integration/server/src/index.js`：新题型题库 / 考试 / 判分 / 阅卷 / 趋势；评语模板与自定义出题动作
- `integration/web/app.js`、`integration/web/app.css`：题库编辑器、建卷、作答、复盘、阅卷与新文案样式
- `apps/ai-engine/src/prompts.js`、`apps/ai-engine/{package.json,src/server.js,test/engine.test.js}`：动作提示与版本 `0.0.24`
- `deploy/docker-compose.yml`、`deploy/.env.example`、`deploy/mysql/init/20-surveyking.sql`、`deploy/nginx/prod.conf.template`、`deploy/nginx/certs/README.md`、`deploy/README.md`
- `scripts/run-surveyking-local.sh`、`scripts/init-surveyking-mysql.py`、`scripts/backup-local.sh`、`scripts/verify-docker-deploy.py`
- `README.md`、`docs/architecture.md`、`integration/README.md`、`docs/runbook.md`
- `docs/screenshots/hub-v24-*.png`（11 张）