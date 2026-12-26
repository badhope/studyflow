# v0.1.0 全面检查与体验优化验收记录

> 2026-12-26 · 学习不通（StudyFlow）· 全栈代码审计、去重合并与阅读 / 交互收口

## 版本说明

按最新版本规范停用 `0.0.x` 连续补丁号，改用常规语义化版本 `vMAJOR.MINOR.PATCH`；本轮从 `v0.1.0` 起步。`integration/server/package.json` 原本即为 `0.1.0`，本轮将 StudyFlow 引擎同步到 `0.1.0`，历史 `v0.0.1`–`v0.0.30` 标签保持不动。

## 检查范围

- `integration/server/src/index.js`（约 6800 行）：路由、鉴权、题库 / 测验 / 作业 / 正式考试、错题本、AI 动作、CSV 导出、安全响应头、错误处理
- `integration/web/app.js`（约 5750 行）与 `app.css`（约 2100 行）：常量与组件复用、死代码、弹窗 / 列表渲染、阅读字号、触控目标、移动端 390px
- `apps/ai-engine`：配置、提示词、免费模型池、HTTP / SSE 服务、版本号与测试
- `deploy` / `scripts`：沿用静态预检与本地等价运行验证

## 发现与调整

### 1. 后端合并与可靠性
- **合并 5 处重复的 CSV 导出响应**为 `sendCsvDownload(res, asciiName, displayName, lines)`：统一 UTF-8 BOM、CRLF 换行、`Cache-Control: private, no-store`、中文文件名 `filename*` 回退与非法文件名字符清洗；覆盖错题本、错题重练卷、单场考试成绩、班级考试成绩汇总、班级作业成绩汇总
- **健康检查补版本号**：`GET /api/health` 返回 `version: "0.1.0"`，便于部署核对
- **安全头收口**：隐藏 `X-Powered-By`，统一添加 `X-Content-Type-Options: nosniff`、`Referrer-Policy: same-origin`、`X-Frame-Options: SAMEORIGIN`
- **500 错误不再泄露内部信息**：统一返回「服务器内部错误，请稍后重试」，详细错误仅写服务端日志
- 清理 `integration/server/src/index.js` 顶部过时的版本流水账注释，改为当前职责与边界说明

### 2. 前端常量合并与死代码清理
- 全局新增冻结的 `LETTERS = ['A'–'F']` 与 `TYPE_LABEL`，删除 11 处局部 `const letters = [...]` 重复定义，并合并 `BANK_TYPE_LABEL`、`BANK_LETTERS` 与 `typeLabel` 别名；选项字母、错题复盘、题库列表、教师试卷等全部统一使用同一份常量
- 删除从未被调用的 `renderChromeError` 死函数
- 为任务点删除 `×` 按钮补 `type="button"` 与可读 `aria-label="删除任务点：…"`

### 3. 阅读手感与触控优化
- 顶栏品牌副标题 `11.5px → 12.5px`，角色标记 `12px → 13px`，消除页面中最后两处小于 12.5px 的可见文字
- 返回链接 `.back-link` 最小高度提升到 40px
- 任务点删除 `×` 按钮触控区域提升到 36×36px，并配合更紧凑的 chip 内边距，避免 chip 被撑高
- 运行时审计教师 / 学员首页、班级三个页签、题库编辑器、新建考试 / 测验弹窗、AI 助手与 390px 手机端：无横向溢出、无小于 12.5px 的可见文字、桌面无小于 36px 的主要按钮
- AI 助手欢迎区文案减负：冗长的评语模板 / 编程题格式说明收进可展开的 `<details>`「查看评语模板与编程题出题格式」，保留两行以内的引导语；压缩欢迎区间距后 1440×960 下四张快捷卡片完整可见，手机展开也不溢出

### 4. 版本与文档
- `apps/ai-engine` 版本号 `0.0.30 → 0.1.0`（`package.json` / `ENGINE_VERSION` / 引擎单测），`integration/server` 保持 `0.1.0`
- 无新增表、数据库迁移、环境变量与第三方依赖

## 验收结果

- 审计 API 专项：**10 / 10 通过**（健康检查版本 0.1.0、三项安全头、隐藏 `X-Powered-By`、五类 CSV 统一响应、验收后演示基线不变）
- 核心业务回归：**6 / 6 通过**（题库创建难度与字母选项、筛选抽题建卷、抽题严格匹配知识点 / 难度、草稿对学员不可见、发布、学员可读）
- Playwright 全站 E2E：**49 / 49 通过**（桌面 1440×960 + 手机 390×844；教师首页 / 班级三页签 / 题库编辑器 / 新建考试 / 新建测验 / AI 助手；学员首页 / 错题本 / 班级三页签；手机师生页面；零 JS 报错、零横向溢出、无小于 12.5px 可见文字、桌面无小于 36px 按钮）
- 助手折叠说明交互实测：桌面与手机展开「查看评语模板与编程题出题格式」均正常、无溢出；任务点 `×` 按钮 36×36px 且带 `aria-label`
- StudyFlow 引擎单测：**12 / 12 通过**（版本对齐 `0.1.0`，真实免费池 75 / 75）
- 部署静态预检：`verify-docker-deploy.py` 全部静态预检通过（本机无 Docker，运行时检查跳过）
- 演示数据恢复基线：考试仅 1 场（id=4）、提交 2、题库 4、错题重练 0、AI 会话 / 消息 / 动作 0、任务点 6（考试任务点 1）、31 张 `integration_*` 表

## 截图

- `docs/screenshots/hub-v010-teacher-class.png`：教师班级页与 36px 任务点删除按钮（桌面）
- `docs/screenshots/hub-v010-assistant.png`：AI 助手欢迎区减负后四张快捷卡片完整可见（桌面）
- `docs/screenshots/hub-v010-mobile-student.png`：390px 手机学员班级页

## 边界与下一步

- 本轮不改变核心业务规则与数据库结构，只做去重、安全收口、阅读 / 交互优化与版本对齐
- README 路线图仅剩部署主机 Docker 运行时实测与真实公网域名 / HTTPS 上线（本机无 Docker 与公网域名）
- 后续可继续考虑：作业附件迁移对象存储与在线预览、RAGFlow 课程知识库、抽题多知识点 / 难度区间组合筛选、离线防作弊