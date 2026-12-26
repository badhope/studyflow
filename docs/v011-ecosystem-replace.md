# v0.1.1 外部生态替换与全站复查验收

日期：2026-12-26 · 版本：v0.1.1（常规语义化补丁版本）

## 1. 本轮复查结论

v0.1.0 把重复的手写实现合并成了单一辅助函数，但仍有 4 类通用能力由自己维护，属于「重复造轮子」且带安全 / 兼容风险：

| 原手写实现 | 风险 / 问题 | 替换为完整生态 | 落点 |
|---|---|---|---|
| `renderAiMarkdown()` 约 85 行自写 Markdown 解析器 | 仅覆盖最简单语法，表格 / 嵌套列表 / 转义边界容易出错，后续维护成本高 | `marked@18.4.4`（GFM Markdown 解析）+ `DOMPurify@3.5.2`（HTML 清洗） | `integration/web/vendor/marked.umd.js`、`purify.min.js`（含 LICENSE），`index.html` 本地引入，`app.js` 调用 |
| `csvCell()` + 3 处路由内 `cell()` + 手工 `join(',')` | 5 个导出路由各写一套 CSV 引号 / 换行转义，字段含引号 / 换行时易漏 | `csv-stringify@6.9.0`（`csv-stringify/sync`） | `integration/server/src/index.js` `sendCsvDownload(res, asciiName, displayName, rows)`，5 条导出全部改为二维 rows |
| 手写 `X-Powered-By` / `nosniff` / `Referrer-Policy` / `X-Frame-Options` 响应头 | 只覆盖 3 个头，缺少 CSP、COOP、CORP 等标准安全头 | `helmet@8.3.1` | `integration/server/src/index.js` 启动中间件；CSP 按现有页面资源收敛，关闭本地 HTTP 会强制升级的 `upgrade-insecure-requests` |
| `parseCookies()` 手写字符串切分、`Set-Cookie` 手写拼接、`Content-Disposition` 手写文件名编码 | Cookie 解码异常输入会抛错；RFC 5987 文件名格式靠手拼 | `cookie@0.7.2` + `content-disposition@0.5.4` | `parseCookies / setSessionCookie / clearSessionCookie` 与 `sendCsvDownload` |

配套处理：为实现严格 CSP，移除 2 处课程封面 `<img onerror="...">` 内联事件，改为 `app.js` 捕获阶段监听的统一兜底（`img.course-cover-img`），CSP 保持 `script-src-attr 'none'`。

## 2. 明确保留、不硬套库的部分（有判断依据）

- **AI 回答原始 HTML 转义**：`marked` 只负责 Markdown 结构，自定义 `Renderer.html` 把原始 HTML 当文本转义，再由 DOMPurify 清洗；AI 回答不能再通过原始 HTML 注入图片或事件属性（与旧版安全边界一致）。
- **SSE 行解析**：`apps/ai-engine` 刻意保持零第三方依赖、无构建、无 npm 安装即可直接 `node src/server.js` 启动；`model.js` 与 hub 的 SSE 解析只有十几行、只消费自家引擎输出，换用 `eventsource-parser` 会给引擎增加依赖与 Docker npm 安装步骤，收益不足，暂保留并记为边界。
- **Haversine 距离 / 随机分组 / 问卷题型解析等业务算法**：属于业务规则或标准数学公式，没有现成「完整生态」可无痛替换；保持现有实现与测试覆盖。
- **已有生态**：HTTP（Express）、上传（multer）、数据库（mysql2）、二维码（qrcode）继续使用，不重复实现。

## 3. Markdown 渲染验收

用真实助手页（临时写入一条含 Markdown 的会话，验收后删除并重置自增）在 1440×960 与 390×844 下验证：

- `#` → h2、`##` → h3、`###`/`####` → h4；加粗 / 斜体 / 行内代码 / 无序列表 / 有序列表 / 引用均正确渲染
- GFM 表格被 `.ai-table-wrap` 包裹且可横向滚动；代码块保留 `pre.ai-code` 与 `data-lang="python"`
- 链接全部补 `target="_blank" rel="noopener noreferrer"`；`javascript:` 链接被 DOMPurify 清洗为空 `href`
- 原始 `<img src=x onerror="alert(1)">` 被转义为文本展示，不产生 img 元素；页面无 CSP 违规、无 `pageerror`、无横向溢出
- 桌面 / 手机截图：`docs/screenshots/hub-v011-assistant.png`、`hub-v011-mobile-assistant.png`

## 4. 后端与全站回归

- 五条 CSV 导出全部实测：错题本（12 列）、错题重练草稿（6 列）/交卷后（9 列）、单场考试成绩（14 列）、班级考试成绩汇总（5 列）、班级作业成绩汇总（6 列）；均通过 UTF-8 BOM、CRLF、列数一致、`Content-Disposition` 中文文件名 + ASCII 回退、`Cache-Control: private, no-store` 校验
- 登录 Cookie 响应确认 `Path=/; HttpOnly; SameSite=Lax; Max-Age=604800`
- 响应头确认 `Content-Security-Policy`、`Cross-Origin-Opener-Policy`、`Cross-Origin-Resource-Policy`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: same-origin`、`X-Frame-Options: SAMEORIGIN`，且无 `X-Powered-By`
- 浏览器多页面巡检（教师 / 学员、1440×960 + 390×844）：首页、班级页、AI 助手、错题本、作业、测验均无 JS 报错、无 CSP 违规、无横向溢出
- `apps/ai-engine` 单测 12 / 12 通过；hub 健康检查 `version: 0.1.1`、引擎 `version: 0.1.1`，免费池 75 / 75 可用

## 5. 版本与边界

- 版本号：`integration/server/package.json`、`apps/ai-engine/package.json`、`ENGINE_VERSION`、引擎单测统一为 `0.1.1`
- 无新增表、无数据库迁移、无新增环境变量
- 新增 npm 依赖（`integration/server`）：`helmet`、`csv-stringify`、`cookie`、`content-disposition`；前端新增本地 vendor：`marked`、`DOMPurify`（含 LICENSE，已记入 `docs/licenses.md`）