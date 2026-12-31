# StudyFlow v1.4.0 代码体检与按需加载验收记录

- 验收日期：2026-12-31
- 线上地址：https://study.badhope.top
- 结论：本轮计划内项目已全部完成并在生产实测通过；`index.js` 按路由继续拆分作为下一轮独立计划，不在本轮宣称完成。

## 1. 代码更新与清理

| 项目 | 结果 |
| --- | --- |
| 后端模块化 | 新增 `integration/server/src/question-utils.js`（316 行），`index.js`（9136 行）通过解构 require 复用，删除内联重复实现；`examLocalAutoCorrect` 兼容计算题 `{value,tolerance}` 对象答案 |
| 前端学习进度仓储 | 新增 `integration/web/learn-store.js`，进度读写/账号合并/云端同步/图谱/统计逻辑独立，`app.js` 只实例化 |
| 重型库按需加载 | 新增 `integration/web/vendor-loader.js`；`index.html` 首屏脚本由 12 个降至 7 个经典 defer 脚本 + 1 个 module 入口 |
| 懒加载接入 | 代码编辑器（含 `openCodeRunner` 加载完成后自动打开）、直播 hls、回放 flv、分析 echarts、深度学习真实训练与工具箱 tf |
| Service Worker | 缓存名 `studyflow-v1.4.0-1`，预缓存新增 `/learn-store.js`、`/vendor-loader.js`，移除 tf/echarts/codemirror/hls/flv/three 等重型资源 |
| 旧内容清理 | 用户可见“卷王答卷”→“答卷编号”；注释“SurveyKing 引擎”→“统一考试引擎”；删除未用常量 `QUIZ_TYPE_LABEL`；`MASTER-PLAN.md` 清理 v1.0 历史 `[~]/[ ]` 快照 |
| 静态缓存 | `/vendor/`、`/assets/`、`/icons/` 返回 `public, max-age=604800, stale-while-revalidate=86400`；入口与业务脚本 `no-cache` |

## 2. 自动化测试与版本

- 后端单测：63/63 通过（新增 `test/v1.4.test.js` 4 项）。
- AI 引擎单测：12/12 通过。
- `scripts/ci-studyflow.sh`：通过（新增前端模块 `node --check`）。
- 版本：integration / ai-engine / lock / 知识追踪 / 学习记忆 / 掌握路径 / Android Manifest / UA 统一 1.4.0。
- Android：`studyflow-android-v1.4.0.apk` 同签名构建成功，`download/version.json` 更新（versionCode 1400，size 20990，sha256 `43242a0dd24461d2ae50b05f8237c5b22fa014b05fddb9153a46864d4cd009c1`）。

## 3. 生产部署与真实页面验收

- 部署前备份：`/opt/studyflow/backups/playedu-20261231-021256.sql.gz.enc`（55280 bytes）。
- 生产镜像：源码与 `package.json`/lock 同步进容器后 commit `studyflow-integration:0.2.0`、`studyflow-ai:0.2.0`，`--profile clamav` 重建 `integration` / `ai-engine`；旧镜像保留 `v130-backup` 标签。
- `/api/health`：`{"ok":true,"service":"integration-hub","version":"1.4.0","schemaVersion":"2"}`。
- AI 引擎：`{"status":"ok","engine":"studyflow-ai","version":"1.4.0", ... "mock":false, "pool":{"total":39,"available":39}}`。
- `/api/app/version`：web 1.4.0；Android available true / 1.4.0 / 1400 / sha256 一致。
- 静态缓存头：`/`、`/app.js`、`/learn-store.js` 为 `no-cache`；`/vendor/echarts.min.js`、`/vendor/tf.min.js` 为 `public, max-age=604800, stale-while-revalidate=86400`。
- 巡检脚本：`/opt/studyflow/scripts/studyflow-healthcheck.sh` 默认 `EXPECT_VERSION=1.4.0`，生产执行 `fail=0 disk=38%`。

### Playwright 真实浏览器检查（Chromium）

- 仓内冒烟 `scripts/e2e-studyflow.py`：12/12 PASS（guest / student / student-mobile / teacher，无控制台错误、无 5xx、无横向溢出）。
- v1.4 专项（1440×1000 桌面 + 390×844 手机）：

| 检查项 | 结果 |
| --- | --- |
| 登录首屏不请求 tf/echarts/codemirror/hls/flv | PASS，0 个重型脚本请求 |
| 学员首页不请求重型脚本 | PASS，0 个 |
| 深度学习第 3 课「TensorFlow.js 真实小模型」 | PASS：点击后按需拉取 `/vendor/tf.min.js`，点「开始真实训练」出现真实 epoch/loss/acc（实测 epoch 24/90 · loss 0.631 · acc 63.9%）且决策边界绘制 |
| 深度学习工具箱（全新会话冷启动） | PASS：按需请求 tf，`window.tf` 可用，MLP 二分类训练场渲染正常 |
| 课程「运行代码」弹窗 | PASS：按需请求 codemirror，CodeMirror 6 编辑器 `.cm-editor` 挂载，Python 3 真实运行返回输出（346 ms） |
| 学员「学习分析」 | PASS：按需请求 echarts，图表 canvas 渲染正常，无控制台错误 |
| 教师「班级学习分析」 | PASS：按需请求 echarts，图表与 3D 星图正常渲染，无控制台错误 |
| 手机 390 首页 | PASS：无重型脚本请求、无横向溢出、无错误 |

### 截图（docs/screenshots/v140/）

- `student-home.webp`：学员首页（首屏轻量脚本版本）
- `deep-learning-realtf.webp`：深度学习真实小模型训练中
- `learning-toolbox.webp`：深度学习工具箱
- `code-runner.webp`：CodeMirror 6 代码运行弹窗与真实运行结果
- `teacher-analysis.webp`：教师学习分析（echarts + 3D 星图）
- `mobile-home.webp`：390px 手机首页

## 4. 边界与下一轮

- `index.js` 仍有约 9136 行路由与数据访问逻辑，本轮只抽出题库纯函数模块；后续可按“认证/班级/测验/考试/作业/直播/AI”路由域拆分，需独立回归，不在本轮虚报完成。
- 直播 hls 与回放 flv 的懒加载逻辑已在生产代码中，但当前生产没有进行中的直播/新录制回放，未能在真实页面触发播放验证；Playwright 冒烟确认相关页面无报错。
- iOS 仍走 PWA，无 IPA；安卓无原生离线下载与原生推送；微信通知未接凭据（延续 v1.3.0 边界）。
