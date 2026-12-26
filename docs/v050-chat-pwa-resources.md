# v0.5.0 验收与上线记录：班级群聊、未读提醒、资源中心筛选与 PWA 离线壳

> 日期：2026-12-26 · 线上：https://study.badhope.top · 版本：0.5.0 · schemaVersion：1

## 一、本次补齐的能力

| 能力 | 落地方式 | 线上验证 |
|---|---|---|
| 班级群聊 | 新增 `integration_chat_message` / `integration_chat_read` 两张表；师生共用 `GET/POST /api/classes/:id/chat` 与 `POST /api/classes/:id/chat/read`，按班级归属 / 成员身份鉴权；单条 ≤1000 字，保留换行 | 教师 / 学员互相收发消息成功，3 秒轮询；手机端群聊卡片正常显示 |
| 群聊未读提醒 | 教师 overview、教师班级卡、学员 overview、学员班级列表与班级页接入 `chatUnreadCount`；首页课程卡 / 学员首页显示未读横幅和「进入群聊 →」；打开群聊自动推进已读游标（排除自己发的消息） | 学员未读横幅与课程卡提示正常；阅读后清除；学员新消息在教师首页显示「班级群聊有 N 条新消息」，点击直达群聊 |
| 群聊深链 | 教师 / 学员班级页均支持 `?tab=interact&focus=chat`，直达群聊卡片并聚焦输入框；沿用 `sessionStorage` 页签记忆，处理完清除 query | 从首页未读入口点击进入群聊，页签与焦点正确 |
| 班级群聊 UI | 教师班级页「课堂互动」新增「班级群聊」卡片，学员班级页「课堂互动」首卡；气泡区分本人 / 他人，老师带「教师」标签；支持 Ctrl / ⌘ + Enter 发送，默认 3 秒轮询，隐藏页签时不轮询、不写已读 | 电脑 1440px、手机 390px 实测无横向溢出、无 JS 报错 |
| 开放资源中心增强 | 从 3 类 12 个官方入口扩展到 4 类 23 个（新增加公开课、电子书、期刊文献、编程与技能学习）；新增分类切换、关键词搜索、数量统计与空结果提示 | 游客 `#/resources` 可访问；分类切换、搜索、无结果、重置全部正常；手机 390px 无横向溢出 |
| PWA 离线壳与安装增强 | 新增 `/sw.js`（仅缓存同源静态资源，`/api/` 与 `/download/` 一律直连不缓存；导航网络优先 + 离线回退 `index.html`）；`index.html` 补 iOS Safari 主屏幕 meta / apple-touch-icon；`manifest.webmanifest` 增加 `id`、分类与三个快捷方式 | `/sw.js` 200；Service Worker 注册激活并生成 `studyflow-v0.5.0-1` 缓存；manifest 含 3 个快捷方式与 192/512 图标 |

## 二、接口与数据

- 新增自动建表：
  - `integration_chat_message (id, class_id, sender_role, sender_id, content, created_at)`，索引 `(class_id, id)`；
  - `integration_chat_read (class_id, user_role, user_id, last_read_id, updated_at)`，主键 `(class_id, user_role, user_id)`。
- 新增接口：
  - `GET /api/classes/:id/chat?afterId=&limit=` → `{ messages, latestId, unread }`；
  - `POST /api/classes/:id/chat { content }` → `{ message, latestId }`；
  - `POST /api/classes/:id/chat/read { lastId? }` → `{ ok, lastReadId }`；不传 `lastId` 时推进到该班最新消息。
- 鉴权：未登录 401；非本班教师 / 非班级成员 403；未知班级 404/403；空消息 400；超过 1000 字 400。
- 教师 `GET /api/teacher/overview` 新增 `stats.chatUnread` 与每个班级 `unreadChat`；教师 / 学员班级详情新增 `chatMessages / chatLatestId / chatUnread`；学员 overview 新增 `chatUnread: { total, items }`，学员班级列表新增 `unreadChat`。
- 版本号统一 `0.5.0`（integration/server、ai-engine、ENGINE_VERSION、引擎测试）。
- 无新增依赖、无环境变量变更；数据库结构版本保持 1（启动 `CREATE TABLE IF NOT EXISTS` 自动建新表）。

## 三、验收结果

- `https://study.badhope.top/api/health` → `ok: true, version: "0.5.0", schemaVersion: "1"`。
- 公网 Playwright 真实登录验收 **31 / 32 通过**；剩余 1 项为 Playwright 代理证书环境下 Service Worker 证书报错，改用忽略证书启动参数单独验证通过：`navigator.serviceWorker.ready` 激活、scope 为 `https://study.badhope.top/`、缓存 `studyflow-v0.5.0-1` 已建立。
  - 教师 / 学员在班级群聊互发消息、轮询收取与本人气泡样式通过；
  - 学员首页群聊未读横幅与课程卡未读提示通过，打开群聊后清除；
  - 学员发送新消息后教师首页出现未读链接，点击直达群聊并看到消息；
  - 390px 手机端群聊与教师首页零横向溢出；360px / 1024px 沿用 v0.3.0 回归约定；
  - 资源中心 4 类 23 条、分类筛选、搜索、空状态、重置全部通过；手机 390px 零横向溢出；
  - 未登录访问群聊 API 返回 401，越权班级返回 403/404，空消息返回 400。
- 页面业务 JS 零报错（初版页面加载前 `/api/me` 的 401 属未登录探测，不计）。
- 引擎单测 12 / 12；服务端 `node --check`、前端 `node --input-type=module --check` 通过。
- 截图：
  - `docs/screenshots/hub-v050-teacher-class-chat-desktop.png`
  - `docs/screenshots/hub-v050-student-home-unread-desktop.png`
  - `docs/screenshots/hub-v050-student-class-chat-desktop.png`
  - `docs/screenshots/hub-v050-student-class-chat-mobile.png`
  - `docs/screenshots/hub-v050-teacher-home-unread-desktop.png`
  - `docs/screenshots/hub-v050-resources-center-desktop.png`
  - `docs/screenshots/hub-v050-resources-center-mobile.png`

## 四、边界说明

- 本期「班级群聊」为班级群组消息（轮询刷新 + 未读游标），不是微信式实时私聊 IM；暂不包含图片 / 文件消息、撤回、@提醒与 WebSocket 推送。
- 电子书 / 期刊 / 公开课仍只提供正版官方入口导航与搜索筛选，不缓存、不转载未授权全文。
- 安卓端沿用 v0.4.0 APK 与新增 PWA 离线壳；iOS 无 IPA（Linux 环境无 macOS / Xcode 签名），iPhone 通过 Safari「添加到主屏幕」使用 PWA。
- LiveKit / RAGFlow / ruoyi-vue-pro 仍为可选扩展，当前生产直播继续使用香港 SRS。
