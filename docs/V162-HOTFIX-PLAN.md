# StudyFlow v1.6.2 线上缺陷热修计划

- 背景：v1.6.0 拆分路由后，v1.6.1 上线巡检在生产 integration 日志发现真实运行时错误：`[hub] memory snapshot failed: crypto.createHash is not a function`。
- 根因：`ai-routes.js`、`notify-routes.js`、`wrongbook-routes.js` 使用 `crypto.createHash / crypto.randomInt` 但未显式 `require('crypto')`；在容器内 CommonJS 模块作用域中，`crypto` 解析为没有 `createHash` 的 Web Crypto 全局对象。
- 范围：只做线上缺陷修复、回归门禁与版本发布，不改业务交互；Android 壳层仅同步版本号与同签名 APK。

## 任务清单

- [x] 1. 修复 `integration/server/src/ai-routes.js`：顶部补充 `const crypto = require('crypto');`，恢复学习记忆快照写入与 `crypto.randomInt`。
- [x] 2. 修复 `integration/server/src/notify-routes.js`：顶部补充 `const crypto = require('crypto');`，恢复 `/api/push/subscribe` 与 `/api/push/unsubscribe` 的 endpoint 哈希。
- [x] 3. 修复 `integration/server/src/wrongbook-routes.js`：顶部补充 `const crypto = require('crypto');`，恢复错题本相关随机数与哈希。
- [x] 4. 加固 ESLint：server / ai-engine 的 Node 全局中关闭 `crypto`（`crypto: 'off'`），漏 `require` 时由 `no-undef` 直接拦下。
- [x] 5. 新增 `integration/server/test/v1.6.2.test.js`：扫描全部 server 源码中 `crypto.*` 用法必须显式 require；检查三个路由模块与 ESLint 配置；检查 1.6.2 全链路版本号。
- [x] 6. 版本升级到 1.6.2：integration / ai-engine package 与 lock、`ENGINE_VERSION`、知识追踪/学习记忆/掌握路径版本、SW 缓存 `studyflow-v1.6.2-1`、巡检脚本默认 1.6.2、Android `1.6.2 / 1602` 并同签名重建 APK。
- [x] 7. 本地验证：integration 测试、AI 引擎测试、ESLint、`bash scripts/ci-studyflow.sh` 全部通过；临时文件验证 ESLint 确实拦截未 require 的 `crypto`。
- [x] 8. 生产部署：备份数据库、打 `v161-backup` 回滚镜像、同步代码与仓库、构建并切换 `0.2.2` 镜像、同步实际执行的 `/opt/studyflow/scripts/studyflow-healthcheck.sh`。
- [x] 9. 生产真实验收：校验版本、签名与 APK 元数据；用真实学员账号调用学习记忆与推送订阅/退订接口；查库确认快照落库、订阅清理为 0；查日志确认无新错误；跑全站路由巡检与班级页全量主/子页签巡检。
- [x] 10. 交付：更新 README 索引、`memory-hub/projects/studyflow.md`，提交 v1.6.2 并同步 GitHub / Gitee / GitCode 与 tag。
