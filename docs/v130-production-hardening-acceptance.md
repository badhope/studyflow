# StudyFlow v1.3.0 生产加固验收（2026-12-31）

> 版本 `1.3.0`，schema 保持 `2`；线上 `https://study.badhope.top`。本版只做 v1.2.x 明确列出的边界收口与生产加固，不虚构未具备的原生能力。

## 1. 完成项对照

| 项 | 结果 | 证据 |
|---|---|---|
| ClamAV 生产实际启用 | 已完成 | compose `clamav` profile 增加 `mem_limit: 1100m`，生产容器 `studyflow-clamav-1` 为 `Up (healthy)`；`.env` 配 `CLAMAV_HOST=clamav / CLAMAV_PORT=3310 / CLAMAV_REQUIRED=0`；教师 `/api/health/details` 返回 `virusScan:{enabled:true,available:true,live:true,status:"PONG",heuristics:true}`；容器内 `clamdscan` 对 EICAR 返回 `Eicar-Test-Signature FOUND`；`scanAttachment` 正常文本走 `clamav+heuristic`，EICAR 被拦截 |
| 生产测验/考试真实试跑 | 已完成 | 班级 1 新建随堂测验 id 8（2 题，选项/题序打乱，2 次机会）与正式考试 id 1（SurveyKing 项目 `Z6cmKX`，单选 30 + 填空 30 + 简答 40，发布状态）；student01/02 各完成 2 次测验取最高 100；考试 student01 客观 60 + 人工 36 = 96 及格，student02 客观 0 + 人工 30 = 30；成绩册返回 `quiz:8`、`exam:1` 列且 CSV 导出含逐题得分 |
| 首屏加载优化 | 已完成 | `index.html` 全部 12 个 vendor 经典脚本改 `defer`（保持顺序，`app.js` 仍为 module），不再逐个阻塞解析；线上 Playwright 验证 `window.tf/echarts/Hls/flvjs` 可用 |
| 安卓原生分享与 Web 分享降级 | 已完成 | `MainActivity.java` 增加 `StudyFlowAndroid` JS Bridge（`@JavascriptInterface share(text)` 调 `ACTION_SEND` 选择器）；新版 APK `1.3.0` / versionCode `1300` / 同签名可覆盖，`version.json` sha256 `2b371893…` size 20990；网页端顶栏新增「分享」按钮，优先安卓桥、次选 `navigator.share`、最后复制链接 |
| 启动冒烟脚本 | 已完成 | 新增 `scripts/smoke-modules.js`，逐个 require 21 个服务端模块并校验 `createSchema/createSession/createV12Files/registerV12Routes/scanAttachment+clamavHealth` 工厂导出；已接入 `scripts/ci-studyflow.sh` |
| 版本与发布 | 已完成 | integration / ai-engine / lock / `ENGINE_VERSION` / 知识追踪 / 学习记忆 / 掌握路径统一 `1.3.0`；SW 缓存 `studyflow-v1.3.0-1`；主站与 AI 引擎生产健康版本均 `1.3.0` |

## 2. 测试与门禁

- 后端单测 `integration/server npm test`：**59/59 通过**（新增 `test/v1.3.test.js` 4 项：ClamAV 健康探测、defer 顺序、分享桥、启动冒烟）。
- AI 引擎单测 `apps/ai-engine npm test`：**12/12 通过**。
- `bash scripts/ci-studyflow.sh`：通过（含 `node --check`、模块冒烟、59 项单测）。
- 生产只读 Playwright `scripts/e2e-studyflow.py`：**12/12 PASS**，桌面学员/教师与手机 390 全部零 pageerror / 零 console error / 零 5xx / 零横向溢出。
- 生产补充截图检查（`docs/screenshots/v130/` 5 张 WebP）：学员首页、随堂测验复盘（100 分）、正式考试成绩单（96 分）、教师班级页、手机 390 首页；均 `overflow=0`、`errors=0`，顶栏分享按钮存在。

## 3. 在线数据与运维

- 备份：部署前执行 `/opt/studyflow/scripts/backup-studyflow.sh`，生成 `/opt/studyflow/backups/playedu-20261231-014235.sql.gz.enc`。
- 镜像：旧版备份 tag `studyflow-integration:v121-backup`、`studyflow-ai:v121-backup`；新镜像以 `docker commit` 更新为 `studyflow-integration:0.2.0`、`studyflow-ai:0.2.0`，并 `--profile clamav up -d --force-recreate --no-deps integration ai-engine`。
- 内存：ClamAV 启用后宿主 `free -m` 可用约 1.3–1.4GB（总 3.9GB）；如后续内存吃紧，可停 `clamav` 服务并清空 `CLAMAV_HOST` 回退启发式扫描（`CLAMAV_REQUIRED=0` 不会阻塞上传）。
- 生产试跑保留数据：班级 1 测验 id 8、考试 id 1、两次测验提交与两次考试提交（含人工批改 36/30）、`integration_task_point` 自动补齐。

## 4. 仍未做的边界（不冒充完成）

- iOS 原生 IPA 仍未产出：当前 Linux 构建机无 Xcode，iOS 使用 Safari PWA（可添加到主屏幕）。
- 安卓仍无原生离线课程下载、原生推送通道；推送继续走 PWA Web Push（真机送达需用户在浏览器授权订阅），系统分享已通过本版 JS Bridge 补齐。
- 微信通知通道仍未接入（无公众号模板消息凭据）。
- ClamAV 为单机 1.1GB 内存上限的可选组件；本次已实际拉起并健康，长期内存余量需关注。
- 旧 PlayEdu 已绑定课程仍只保留 `LEGACY_PLAYEDU_PC_URL` 单一外链兜底。
