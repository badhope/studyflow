# v0.4.0 验收与上线记录：安卓端、直播课堂、资料预览、课程通知、开放资源与 PlayEdu 示范数据

> 日期：2026-12-26 · 线上：https://study.badhope.top · 版本：0.4.0 · schemaVersion：1

## 一、本次补齐的能力

| 能力 | 落地方式 | 线上入口 / 验证 |
|---|---|---|
| 安卓客户端 APK | 原生 WebView 壳（`android/`，包名 `cn.badhope.studyflow`，minSdk 24 / targetSdk 34），支持文件选择上传、下载、定位、返回键与离线错误页；v2/v3 签名 | https://study.badhope.top/download/studyflow-android.apk （200，约 21KB）；源码与构建脚本 `android/`，签名密钥本地私有不入库 |
| PWA 安装 | `manifest.webmanifest` + 192/512 图标 + theme-color | `/manifest.webmanifest`、`/icons/icon-192.png`、`/icons/icon-512.png` 返回 200 |
| 文档在线预览 | kkFileView 启用（384MB 堆上限，默认禁用 CAD 扩展名），integration 通过 `KKFILEVIEW_PUBLIC_URL` 拼接预览地址 | `https://preview.study.badhope.top/onlinePreview?url=<Base64+urlEncode>` 返回「PDF图片预览」页面；班级资料 PDF 预览实测通过 |
| 课程资料 | 教师上传 / 删除（multipart，≤10MB，白名单 PDF/Office/文本/图片），落盘 `integration-uploads`；学员预览 + 下载；公开 token 下载 | 班级 1 已有「Python 课程导学资料」「Python 课程说明」；教师端预览 / 下载 / 删除与学员端资料展示实测通过 |
| 课程通知 | 教师发布 / 置顶 / 删除，学员已读；首页未读提醒横幅与班级页通知卡 | 班级 1 通知「第 3 周课程安排」；学员首页未读 1 条并可点「知道了」，已读人数回写 |
| 直播课堂 | 香港入口机独立 SRS 6（systemd `studyflow-srs`，RTMP 1935 / 本机 API 1985 / 本机 HLS 18081），香港 Nginx `srs.study.badhope.top` 反代 18081；SRS `on_publish` 回调 integration 校验 live room 的 active stream_key；前端 hls.js 本地 vendor | 实测 ffmpeg 推流到 `rtmp://83.229.127.54:1935/live/<key>`，HLS 播放列表与切片 200，浏览器学员端 / 公开直播页 `video.readyState=4`，无 CORS / CSP 报错 |
| 开放资源中心 | 新增公开页 `#/resources`（未登录可访问）：国内公开课 / 电子书 / 期刊官方入口 12 个，不收录盗版内容 | 游客打开 `#/resources` 显示「课程资源与学习资料」、12 个资源卡与「登录学习不通」按钮 |
| PlayEdu 课程资源上传 | RustFS 启用 `RUSTFS_SERVER_DOMAINS=s3.study.badhope.top` 虚拟主机风格；证书补 SAN `playedu.s3.study.badhope.top`；网关与香港中转接受 `playedu.s3`；S3 桶策略仅允许匿名读 `images/*` | 管理后台 `/api/backend/v1/upload/minio` 上传头像 / 封面 / 视频成功；学员端登录、课程详情、课时播放接口返回签名视频地址（Range 206） |
| 示范学员与课程 | PlayEdu 创建 2 名示范学员并加入班级 1；上传封面与 8 秒示范视频，创建 2 课时课程并绑定班级 1 | 部门「数据科学系」；学员 `student01@example.com` / `student02@example.com`（密码记录在私有账号表）；课程「Python 程序设计基础」2 课时；班级 1 已有 2 名学员 / 1 门课程 |

## 二、部署拓扑变化

- **源站（Rubbish 生产机 /opt/studyflow）**：移除内置 `srs` 服务与网关 `srs.*` 站点，新增 `RUSTFS_SERVER_DOMAINS` / `RUSTFS_REGION`、`S3_SERVER_DOMAINS`；integration 注入 `KKFILEVIEW_PUBLIC_URL`、`SRS_HTTP_PUBLIC_URL`、`SRS_RTMP_PUBLIC_URL=rtmp://83.229.127.54:1935/live`。
- **香港入口机（83.229.127.54）**：`/opt/studyflow-srs/srs`（从 ossrs/srs:6 镜像提取的二进制）+ `srs.conf`，systemd 常驻；UFW 仅新增放行 1935/tcp；Nginx 新增 `sites-available/studyflow-srs`（443 TLS → 127.0.0.1:18081）；恢复 `stream.d/astra.conf` 移除临时 RTMP 转发；证书 SAN 增加 `playedu.s3.study.badhope.top`。
- **S3 桶策略**：`playedu/images/*` 允许匿名 `s3:GetObject`，`videos/*` 仍为私有并由 PlayEdu 签名访问；`/api/media/:rid` 课程封面 / 头像代理恢复 200。
- **仓库同步**：`deploy/srs.conf` 与 `deploy/systemd/studyflow-srs.service` 保存香港 SRS 实际配置；`deploy/docker-compose.yml`、`deploy/nginx/{prod,http-gateway}.conf.template`、`.env.example` 与 `scripts/verify-docker-deploy.py` 已收口。

## 三、验收中发现并修复的问题

1. 教师班级页崩溃：`PUBLIC_LINK_BASE_FOR_UI` 未定义 → 补齐常量 `location.origin + '/#/live/'`。
2. 直播 HLS 被 CSP 拦截（`connect-src 'self'`）→ Helmet CSP 增加 `connect-src https://srs.study.badhope.top`、`media-src` 允许 SRS 与 `playedu.s3`、`img-src` 允许 `playedu.s3`。
3. 香港 Nginx 与 SRS 重复下发 `Access-Control-Allow-Origin: *` 导致 CORS 多值失败 → 去掉 Nginx 重复头，保留 SRS 自带头。
4. 游客打开 `#/resources` 落入登录页 → 路由与 boot 提前放行 `#/resources`，新增游客顶栏与登录按钮；登录页移除会误导的旧演示账号按钮（公开仓库不写入真实账号密码）。
5. PlayEdu 上传报 `NoSuchBucket` → RustFS 开启虚拟主机桶域名 + 证书 SAN + 网关 / 香港中转 server_name；上传成功。
6. 课程封面 `/api/media/2` 404 → 通过标准 S3 桶策略开放 `images/*` 只读，媒体代理恢复 200。

## 四、验收结果

- `GET https://study.badhope.top/api/health` → `ok: true, version: "0.4.0", schemaVersion: "1", classes: 1, codeSandbox 4 语言可用`。
- 引擎单测 `npm test` 12/12 通过；`node --check` 服务端、`node --input-type=module --check` 前端通过；`python3 scripts/verify-docker-deploy.py` 全部通过。
- Playwright 真实浏览器验收：教师端课程资料 / 课程通知 / 直播课堂卡片正常渲染；资料上传、通知发布、直播创建与结束成功；学员首页未读通知 1 条、班级页展示资料 / 通知 / 直播；推流期间学员端与公开直播页 HLS 视频 `readyState=4`，无 CORS / CSP 报错；游客资源中心标题与 12 个资源卡正常；手机 390px 学员班级页零横向溢出。
- PlayEdu：`student01@example.com` 前台登录成功；课程 1 详情返回 2 课时与封面；课时播放接口返回视频签名地址，Range 请求 206 `video/mp4`。
- 截图：`docs/screenshots/hub-v040-teacher-home-desktop.png`、`hub-v040-teacher-resources-desktop.png`、`hub-v040-teacher-interact-desktop.png`、`hub-v040-student-home-desktop.png`、`hub-v040-student-class-live-desktop.png`、`hub-v040-public-live-desktop.png`、`hub-v040-resources-center-desktop.png`、`hub-v040-student-home-mobile.png`、`hub-v040-student-class-mobile.png`。

## 五、边界说明

- iOS 无 IPA：当前构建环境为 Linux，无 macOS / Xcode，无法签名打包 IPA；iPhone 可直接用 Safari 访问移动端页面或添加到主屏幕（PWA）。
- 群聊通知：当前提供「课程通知（公告 + 置顶 + 已读人数）」与既有「主题讨论（发帖 / 回复 / 点赞 / 置顶 / 精华）」，未实现实时 IM 聊天室。
- 电子书 / 期刊 / 公开课：仅提供官方开放入口导航，不收录盗版全文。
- 可选扩展：LiveKit / RAGFlow / ruoyi-vue-pro 仍未在生产启用；生产直播采用 SRS。
