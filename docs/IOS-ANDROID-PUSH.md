# Android 原生通知与 iOS PWA 推送说明（v1.7.0）

## Android

- 安装包：`https://study.badhope.top/download/studyflow-android.apk`（v1.7.0，versionCode 1700，与历史版本同签名可覆盖安装）。
- 登录后 App 会启动 `NotifyService`（`dataSync` 前台服务），在前台常驻一条低优先级“正在同步学习通知”通知，每 20 秒请求 `/api/notifications`，有新未读时发系统通知；点击通知回到 App。
- 保留 `AlarmManager` 15 分钟兜底轮询；App 被系统彻底停止/重启后由 `BootReceiver` 恢复闹钟。
- 退出登录（Cookie 清空）或接口返回 401/403 时自动停止服务并清除已提醒标记。
- Android 13+ 首次启动会请求 `POST_NOTIFICATIONS` 权限，需用户允许后才能在通知栏看到提醒。
- Android 15 对 `dataSync` 前台服务有累计 6 小时限制，超时后系统停止前台服务并自动退回 15 分钟闹钟轮询；重新打开 App 会再次启动前台服务。
- 本方案不使用 FCM/厂商推送（无 `google-services.json` 等外部凭据），因此不承诺 App 进程被彻底杀死后的实时送达；如后续需要毫秒级系统推送，需接入 FCM 或华为/小米等厂商通道并补充凭据。

验证命令（已在本轮执行）：

```bash
aapt2 dump badging android/build/studyflow-android-v1.7.0.apk        # versionCode=1700 versionName=1.7.0
aapt2 dump xmltree ... --file AndroidManifest.xml                     # NotifyService + foregroundServiceType=dataSync
apksigner verify --print-certs ...                                    # SHA-256 7b01c2cc...f674 与线上一致
```

## iOS（增强 PWA，无原生 IPA）

- 当前构建环境为 Linux，无 Xcode/Apple 开发者签名能力，**不提供 IPA**；iOS 使用 PWA。
- 系统要求：iOS 16.4 及以上；必须用 Safari 打开 `https://study.badhope.top/`，点「分享 → 添加到主屏幕」，再从主屏幕图标打开。
- 从主屏幕打开后进入「通知中心 → 浏览器推送」，允许通知并点击「开启浏览器通知」，即通过标准 Web Push（VAPID）订阅；`sw.js` 已实现 `push` 与 `notificationclick`。
- 未添加到主屏幕时，通知面板会显示明确引导并禁用订阅按钮（`app.js` 的 `iosNeedsInstall` 分支），避免用户在 Safari 标签页里反复失败。
- 需要真正的 iOS 原生 App/APNs 推送时，需要 macOS + Xcode + Apple Developer 账号另行构建，不能由当前 Linux 环境产出。

## 企业微信群机器人（可选通道）

- 环境变量：`WECHAT_WORK_WEBHOOK_URL=https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=...`。
- 未配置时安全跳过，通知中心如实显示「企业微信群提醒：未配置」；本轮已用本地模拟端点验证真实 HTTP POST + markdown + errcode 处理，但生产环境没有用户自有企业微信群机器人 URL，因此未伪造“已配置”。
