# v0.0.25 跨模块审计与可靠性收口验收记录（2026-12-25）

> 版本：`0.0.25` · 对应提交见仓库 `v0.0.25` 标签 · 无新增数据表、无新增环境变量、不改判分规则

## 1. 审计范围

- 后端统一薄层 `integration/server/src/index.js`（约 6200 行）：题库 / 正式考试新题型校验、`mapExam`、AI 教师动作与事件、考试题库抽题、错题本与趋势。
- 前端 `integration/web/app.js`（约 5400 行）与 `app.css`：题型标签映射、考试作答 / 待批改 / 阅卷与错题本展示。
- 脚本与部署：`scripts/init-surveyking-mysql.py`、`scripts/run-surveyking-local.sh`、`deploy/nginx/prod.conf.template`、`scripts/verify-docker-deploy.py`、`deploy/docker-compose.yml`、`.gitignore`。
- 文档：`README.md`、`integration/README.md`、`docs/architecture.md`、`docs/runbook.md`、`deploy/README.md` 与实际行为一致性。

## 2. 发现与修复

### 2.1 高优先：SurveyKing MySQL 初始化幂等（数据丢失风险）

- **问题**：`scripts/init-surveyking-mysql.py` 每次调用都会直接执行上游 `init-mysql.sql`，其中包含 `DROP TABLE IF EXISTS`；`run-surveyking-local.sh` 在 `SURVEYKING_DB=mysql` 模式下每次启动都会先调用它，第二次启动会清空已有 SurveyKing 考试项目。
- **修复**：初始化前查 `information_schema.tables`，库内已有表默认跳过并打印现有用户 / 项目数；仅空库或显式 `--force` 才导入。启动脚本继续默认不带 `--force`。
- **实测**：本地 `surveyking` 库已有 21 张表 / 1 个项目时重复执行 → `跳过初始化（保留现有数据）`，项目数仍为 1；独立临时库 `surveyking_reinit_test` 验证首次导入 → 再次跳过 → `--force` 重建，完成后已删除临时库。

### 2.2 自定义出题解析与事件语义

- **问题 1（标题吞题干）**：`buildTeacherActionProposal` 先压平空白，标题正则一直取到 60 字，导致「标题：v25审计AI小测\n题目：1. 单选：…」把题干并入小测标题。
- **修复 1**：先切出「题目：」前的指令段 `ruleText`，标题只从该段解析并截断到第一个「题目：」之前；规则解析同样只用 `ruleText`。
- **问题 2（事件记错来源）**：自定义出题生成小测草稿后，`quiz_create` 事件把 `drawnFromBank` 记成题目总数，与题库抽题混淆。
- **修复 2**：提案 payload 记录 `custom: viaCustom`；执行事件写 `drawnFromBank: payload.custom ? 0 : questions.length` 与 `customQuestions: !!payload.custom`。
- **实测**：教师助手生成自定义小测提案 → 确认执行 → 标题精确为「v25审计AI小测」、事件 `questionCount=1, drawnFromBank=0, customQuestions=true`，随后清理小测与事件。

### 2.3 合并复用与减少重复计算

- **新题型校验复用**：`normalizeQuestionItem`（班级题库）与 `normalizeExamQuestions`（正式考试）中填空答案是 1–5 条且单条 ≤120 字、计算答案数值有限且允许误差 0–1000000（保留 6 位）、编程参考答案 ≤2000 字的校验原本重复。v0.0.25 抽为 `validateFillAnswers` / `validateCalcSpec` / `codeReferenceOf`，两处共用。
- **`mapExam` 重复解析**：原来连续调用 4 次 `parseExamQuestions(row)`；改为函数内只解析一次，再统一统计 `subjective / code / manual / fill / calc` 数量。
- **前端题型标签**：`app.js` 中 6 处 `const TYPE_LABEL`、1 处 `typeLabel`、1 处 `BANK_TYPE_LABEL` 各自重复维护；合并为 IIFE 顶层 `const TYPE_LABEL = Object.freeze({...})`，`BANK_TYPE_LABEL` 与 `typeLabel` 直接引用它，新增题型只改一处。

### 2.4 生产配置与文案优化

- **nginx 80 跳转**：原 `listen 80 default_server` 把所有 HTTP 请求都 301 到 `portal.${SITE_DOMAIN}`；改为 `map $host $https_redirect_host`，8 个已知子域跳回自身 HTTPS，未知域名 / IP 仍回 portal。预检脚本同步断言，本地渲染 `nginx -t` 通过。
- **待批改文案**：待批改成绩标签由「客观题 X 分」统一为「自动判分 X 分」，与 v0.0.24 引入填空 / 计算的自动判分语义一致（错题本说明里的「客观题」保留，因为错题本仍只收选择题）。
- **Python 缓存**：`.gitignore` 增加 `__pycache__/` 与 `*.pyc`。

## 3. 验收结果

| 项目 | 结果 |
|---|---|
| 审计 API 回归 `/tmp/api_v25_audit.py` | **26 / 26** 通过：题库 / 考试非法输入 400 文案、混合新题型考试创建与班级详情 `fillCount/calcCount/codeCount/manualCount`、AI 自定义出题提案 / 标题 / 确认 / 事件语义、清理后基线 |
| 前端冒烟 `/tmp/e2e_v25_smoke.py` | 通过：教师班级页 / 新建考试弹窗出现填空、计算、编程题型；学员错题本正常渲染「单选题」；390px 无横向溢出；无页面 JS 错误 |
| 引擎单测 | `node --test` **12 / 12**，版本对齐 `0.0.25` |
| 部署静态预检 | `python3 scripts/verify-docker-deploy.py` 全部通过（含新 80 端口跳转断言） |
| SurveyKing 初始化幂等 | 见 2.1，已有项目保留 + `--force` 重建均实测 |
| 演示数据基线 | 31 张集成表；测验 2、考试 1、题库 4、任务点 6、掌握 0、重练 0、移除 0、AI 会话 0、AI 动作 0 |

## 4. 本轮未改动（留作后续）

- `integration/server/src/index.js` 与 `integration/web/app.js` 仍是单文件大源码（6000 / 5400 行级）；继续按域拆模块收益与回归成本都高，本轮只做低风险复用收口，不强行拆文件。
- `app.css` 里 v0.0.22–v0.0.24 追加样式与旧响应式段仍有少量可合并选择器；视觉回归成本高，暂不合并。
- 自定义出题仍只支持单选 / 多选 / 判断；填空 / 计算 / 编程自定义出题、随堂测验新题型、编程代码沙箱自动评测仍属后续功能项，不在本次维护版本范围。
- Docker 运行时实测与真实公网域名 / 证书签发仍受当前无 Docker、无公网域名环境限制；本地等价实测与静态预检已通过（边界同 v0.0.24）。
