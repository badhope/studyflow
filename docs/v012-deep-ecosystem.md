# v0.1.2 深度生态替换与全站复查

日期：2026-12-26 · 版本：v0.1.2（常规语义化补丁版本）

## 1. 本轮深挖出的隐藏手写实现

v0.1.1 已替换 Markdown / CSV / 安全头 / Cookie / 下载文件名；本轮继续向下挖（含不易察觉的工具函数与三端重复解析），把以下 7 类通用能力交给成熟生态：

| 原手写 / 缺失能力 | 位置 | 替换 / 增强 | 说明 |
|---|---|---|---|
| 手写 HMAC-SHA256 + base64url 会话令牌 | `integration/server/src/index.js` `signSession / verifySession / b64url` | `jsonwebtoken@9.0.3`（标准 HS256 JWT） | 标准 `iat / exp / iss` 声明，`expiresIn: 7d`，校验算法白名单 `HS256` 与 `issuer=studyflow-hub`；旧两段式令牌一次失效，重新登录即可 |
| 手写 `new Date(String(s).replace(' ','T'))` 与 `+8h` 拼接（分散 20+ 处） | 后端时间窗口 / 倒计时 / 签到 / 作业截止 / 考试 / CSV；前端 `parseDate / fmtClock / fmtDateTime / todayText / aiTimeShort` | `dayjs@1.11.23` + `utc` 插件（前端本地 vendor `dayjs.min.js` + `dayjs.utc.js` + LICENSE） | 数据库 `DATETIME` 字符串统一按北京时间 `+08:00` 解析与显示；兼容 `Date` 对象、带时区 ISO 与纯日期；修复浏览器 / 容器在非东八区时的 8 小时偏差风险 |
| 手写 Haversine 距离公式 | `haversineMeters`（定位签到半径校验） | `geolib@4.0.2` `getPreciseDistance` | 标准地理距离库，返回四舍五入米数；与旧公式相差约 0–2 米（地球半径取值不同），半径判定更稳妥 |
| 手写 FNV-1a + Mulberry32 伪随机数 | `seededRand`（测验 / 考试选项确定性乱序） | `seedrandom@3.0.5` | 同一「测验 / 考试 + 学员 + 题号 / 次数」种子稳定复现；上线后选项顺序会按新种子序列重排一次，之后固定不变 |
| 三处重复手写 SSE 行缓冲解析 | hub 代理、引擎 `model.js`、前端 `sendAiMessage` | `eventsource-parser@4.1.3`（引擎 ESM 依赖 + 前端本地 vendor `integration/web/vendor/eventsource-parser/` + LICENSE） | 标准 WHATWG SSE 解析：兼容多行 `data:`、CRLF / LF、注释行与残缺分块；hub 原样转发字节并累计全文 / 模型 / 错误，引擎解析上游 delta，前端逐事件刷新界面；前端改为原生 ES Module（`<script type="module" src="/app.js">`） |
| 手写上传文件名清洗正则 | `safeUploadName` | `sanitize-filename@1.6.5` | 统一处理非法路径字符 / 控制字符 / 保留名，再保留原有 NFC 规范化、中文兜底与 120 字符截断 |
| 缺失的标准中间件 | Express 应用层 | `compression@1.8.2`、`express-rate-limit@8.7.6` | `compression` 对 ≥1KB 的静态资源 / JSON 启用 gzip（AI 流式接口 `/api/assistant/*` 明确跳过，避免缓冲破坏逐字输出）；登录接口加 20 次 / 15 分钟 IP 失败限流（成功登录不计数，返回 `RateLimit` / `RateLimit-Policy` 头），挡在 PlayEdu 自身上游限流之前 |

补充：前端 `index.html` 增加 `dayjs` 与 UTC 插件本地脚本；`eventsource-parser` 以原生 ESM 文件放入 `integration/web/vendor/`，浏览器直接 `import`，无需构建步骤。引擎 Dockerfile 改为安装 `package-lock.json` 锁定依赖；本地引擎启动前需 `npm install --omit=dev`。

## 2. 评估后保留的实现（避免为换而换）

- **业务规则 / 解析器**：`parseCustomQuizQuestions`（教师按行输入自定义题目）、编程题测试用例解析、评语模板条件分段、SurveyKing 建卷映射、代码沙箱调度等均属于本项目业务语义，没有可直接替代的通用库；保持并继续由回归测试覆盖。
- **`randomCode` 邀请 / 签到码**：使用 Node 原生 `crypto.randomInt` 与去歧义字母表，已是安全随机源；引入 `nanoid` 只会增加依赖，不替换。
- **`code-sandbox.js`**：必须支持 Python / C / C++ 真实编译运行，不能用 JS 进程内 VM 替代；保持独立临时目录 + 子进程超时 / 资源限制方案。
- **`esc()` HTML 转义**：单行标准映射，风险低；AI Markdown 的 XSS 防护已由 DOMPurify 承担。
- **`decodeUploadName`**：用于修复 multipart 文件名 latin1 → UTF-8 乱码的兼容逻辑，属于运行环境适配，保留启发式判断。
- **图表 / 代码编辑器**：当前页面为轻量 CSS 进度条与原生 textarea，没有自写复杂图表 / 编辑器；未额外引入 ECharts、Monaco 等重型库，保持轻量。

## 3. 验收结果

- **会话**：登录后 Cookie 为三段式 JWT，载荷含 `uid / role / name / email / iat / exp / iss`；`/api/me` 200；Cookie 仍为 `Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`；旧两段式令牌 401。
- **真实 AI 全链路**：经 hub SSE 代理 → 引擎 `eventsource-parser` → 免费模型池（75/75，当前 `deepseek-v4.1-flash-CH`）返回 `你好` / `收到`，前端 `sendAiMessage` 逐字渲染成功；无 JS 报错、无 CSP 违规。
- **引擎单测**：`node --test` 12 / 12 通过（含真实模型 SSE 与免费池切换）。
- **CSV 五条导出**：错题本 12 列、重练草稿 6 列 / 交卷 9 列、单场成绩 14 列、考试汇总 5 列、作业汇总 6 列；BOM / CRLF / 列数 / `Content-Disposition` / 私有缓存全部通过。
- **页面巡检**：教师 / 学员 × 1440×960 / 390×844 共 18 个页面（首页、班级、助手、错题本、作业、测验）均无 JS 报错、无 CSP 违规、无横向溢出。
- **压缩**：`/app.js` 与 `/api/teacher/classes/10` 返回 `Content-Encoding: gzip` + `Vary: Accept-Encoding`；SSE 流式响应无 `Content-Encoding`。
- **登录限流**：连续错误密码第 21 次起返回 429（20 次 401 + 3 次 429 实测）；重启 hub 清空内存计数后登录恢复 200。
- **确定性**：测验 / 考试接口连续两次返回完全一致（选项顺序稳定）；部署静态预检通过。

## 4. 边界与变更提示

- 新依赖（`integration/server`）：`jsonwebtoken`、`dayjs`、`geolib`、`seedrandom`、`sanitize-filename`、`compression`、`express-rate-limit`、`eventsource-parser`；`apps/ai-engine`：`eventsource-parser`（唯一运行时依赖）；前端本地 vendor：`dayjs.min.js`、`dayjs.utc.js`、`eventsource-parser/*`（均含 LICENSE）。
- 升级影响：① 旧会话 Cookie 失效一次，需重新登录；② 进行中的测验 / 考试选项按新种子顺序重排一次；③ 引擎本地运行前需 `npm install --omit=dev`（Docker 已自动安装）；④ 登录失败达到 20 次 / 15 分钟会返回 429。
- 无新增表、无数据库迁移、无新增环境变量。