# StudyFlow v1.6.1 复检修复计划

- 基线：v1.6.0（commit `94fbb250`，tag `v1.6.0`，线上 https://study.badhope.top）。
- 触发：用户“继续”后按上线验收口径逐项复检 v1.6.0 新增能力，凡是“代码写了但真实场景不闭环”的都要修。
- 目标：修掉复检发现的真实缺口，打包为 v1.6.1 并重新部署、实测、同步三端；不改变核心架构，不伪造未具备的能力。
- 验收口径：单测、CI/ESLint、Android 同签名构建、生产部署与健康检查、Playwright 冒烟、通知中心真实页面检查全部通过。

## 一、复检发现与修复

### 1. Android 退出登录后旧会话残留

- 问题：`MainActivity.onPageFinished` 与 `ShareBridge.syncSession()` 只在 Cookie 非空时调用 `NativeNotify.saveCookie`，用户退出后本地仍保存旧会话 Cookie，后台继续轮询且通知栏残留旧账号提醒。
- 修复：
  - [x] `onPageFinished` 无条件保存当前 Cookie（空串也覆盖），退出即清空
  - [x] `syncSession()` 同样无条件保存；只在 Cookie 非空时重排闹钟
  - [x] `NativeNotify.saveCookie()` 检测 Cookie 变化/清空时删除已提醒标记，并在清空时 `cancel()` 通知
  - [x] 轮询收到 401/403 时清空本地 Cookie、已提醒标记并取消通知，不再用失效会话反复请求

### 2. 重启 / 覆盖安装后通知轮询丢失

- 问题：`AlarmManager` 定时器在系统重启或应用覆盖升级后会被系统清空，原实现只有 App 启动时才重新 `schedule()`，重启后直到再次打开 App 都没有通知轮询。
- 修复：
  - [x] 新增 `BootReceiver`，监听 `BOOT_COMPLETED` 与 `MY_PACKAGE_REPLACED`，恢复通知渠道并重新 `schedule()`
  - [x] `AndroidManifest.xml` 增加 `RECEIVE_BOOT_COMPLETED` 权限并注册 `.BootReceiver`

### 3. Android 通知去重过于粗糙、休眠不唤醒

- 问题：旧逻辑只把第一条未读的 `type|title|body` 作为 key，同一用户有第二条新未读或同标题新通知时不会提醒；使用 `AlarmManager.RTC` 在设备休眠时不会唤醒；`connectTimeout + readTimeout` 上限 16 秒超出 BroadcastReceiver 约 10 秒预算。
- 修复：
  - [x] 签名改为“Cookie 哈希 + 未读总数 + 全部未读 id”批次签名，同一批未读只提醒一次，新增/变化/清空都能正确触发
  - [x] 未读清零时移除提醒标记并取消旧通知
  - [x] `AlarmManager.RTC` 改为 `RTC_WAKEUP`（Doze 下仍可能被系统顺延，保留如实边界说明）
  - [x] 连接/读取超时各 6 秒，避免超出广播接收器执行预算

### 4. 通知中心没有展示企业微信群通道

- 问题：后端 `/api/push/status` 已返回 `channels.wechatWork`，但前端 `openNotifCenter()` 从未读取，也没有展示；“发送测试通知”仍按 `subscribed > 0` 禁用，导致只配置微信通道时无法测试；成功 toast 不区分 Web Push 与微信。
- 修复：
  - [x] 通知中心增加“企业微信群提醒：已配置（系统通知群，由服务端发送）/ 未配置（服务端未设置 WECHAT_WORK_WEBHOOK_URL）”状态行
  - [x] 测试按钮启用条件改为 `subscribed > 0` 或 `channels.wechatWork` 任一为真
  - [x] toast 按实际成功渠道提示（设备 / 企业微信群 / 两者）

### 5. 微信通道返回校验

- 问题：`sendWeChatWork` 在 HTTP 200 但响应非 JSON 或被解析为空时，`payload=null` 会落到 `errcode=0` 被误判为成功。
- 修复：
  - [x] HTTP 200 但 payload 为空/非对象时返回 `ok:false, error:'微信接口返回格式异常'`
  - [x] 单测覆盖非 JSON 与 null 两种路径

### 6. 生产部署脚本同步遗漏（验收时发现）

- 问题：v1.6.1 首次部署时只同步了 `/opt/studyflow/repo/scripts/studyflow-healthcheck.sh`，生产实际执行的是 `/opt/studyflow/scripts/studyflow-healthcheck.sh`，巡检报 version mismatch。
- 修复：
  - [x] 同步并覆盖 `/opt/studyflow/scripts/studyflow-healthcheck.sh`，确认默认 `EXPECT_VERSION=1.6.1`
  - [x] 重跑巡检 `fail=0`

## 二、版本与发布

- [x] 全链路版本号 1.6.1：integration / ai-engine / package-lock / 知识追踪 / 学习记忆 / 掌握路径 / `ENGINE_VERSION` / SW 缓存 `studyflow-v1.6.1-1` / 巡检脚本默认 1.6.1
- [x] 新增 `integration/server/test/v1.6.1.test.js` 4 项回归测试，并更新历史测试版本断言
- [x] Android 1.6.1（versionCode 1601）同签名构建，更新 APK 与 `version.json`
- [x] 生产备份、回滚镜像标签 `v160-backup`、新镜像 `0.2.1`、重建 integration 与 ai-engine、巡检 fail=0
- [x] 生产 Playwright 冒烟 12/12、通知中心真实页面检查通过并截图
- [x] Git 提交、tag `v1.6.1`、推送 GitHub / Gitee / GitCode 三端，更新项目记忆卡
