# v1.3.0 生产加固与剩余边界收口计划（2026-12-31）

> 承接 v1.2.0/v1.2.1：主功能与代码卫生已收口，本轮只做之前明确列出的边界与生产加固，不改数据库 schema（保持 v2）。

## 待办与验收
- [x] **ClamAV 生产实际启用**：compose `clamav` profile 加内存上限并拉起，`.env` 配置 `CLAMAV_HOST=clamav`、`CLAMAV_PORT=3310`、`CLAMAV_REQUIRED=0`；`/api/health/details` 返回 `virusScan.clamav.available=true`；实测带 EICAR 特征的上传被拒绝、正常文件通过；内存不 OOM、巡检 fail=0。
- [x] **生产真实测验/考试试跑**：班级 1 新建随堂测验与正式考试（本地题型），学员 student01/02 完成作答，验证成绩册/报告读取 `integration_quiz_submission`、`integration_exam_submission`，保留试跑数据；完成后成绩册不再为空。
- [x] **首屏加载优化**：`index.html` 所有经典 vendor 脚本加 `defer`，避免逐个阻塞解析；实测桌面/手机关键页零错误、零 5xx、零溢出、`window.tf/echarts/Hls/flvjs/CodeMirror` 在需要页面仍可用。
- [x] **安卓原生能力补强**：WebView 增加 JS Bridge `StudyFlowAndroid.share(text)` 调用系统分享；网页端 `navigator.share` / 桥接兜底分享当前页面或文本；重建安卓 1.3.0（versionCode 1300）并更新 `version.json`、`/api/app/version`。
- [x] **本地启动冒烟脚本**：新增 `scripts/smoke-modules.js` 校验所有 server 模块可 require 且工厂导出类型正确，纳入 `ci-studyflow.sh`；防止再次出现 `require('./schema')(...)` 类启动期错误。
- [x] **版本与发布**：统一 `1.3.0`（integration、ai-engine、lock、ENGINE_VERSION、知识追踪/记忆/掌握路径、SW `studyflow-v1.3.0-1`）；单测/AI 单测/CI 通过；生产部署、Playwright 截图、验收文档、三端 main + tag `v1.3.0`。
