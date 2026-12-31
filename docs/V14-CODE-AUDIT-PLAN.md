# StudyFlow v1.4.0 代码体检、模块化与按需加载计划

> 状态：`[ ]` 未开始，`[~]` 进行中，`[x]` 已做完。本轮目标来自用户要求：“检查完成情况，更新已有全部代码，优化，去除旧代码旧内容，模块化，优化强化各个部分”。延续 v1.3.0 基线，不新增业务大功能，专注让代码更轻、更清晰、更快。

## 1. 全量盘点与旧内容清理

- [x] 盘点前端/后端大文件：`app.js` 10296 行、`index.js` 9395 行、`dl-viz.js`、`v12-routes.js`、`dl-toolbox.js`、`schema.js`、`v12.js`
- [x] 清理用户可见旧品牌“卷王答卷” → “答卷编号”；`app.css` 注释“SurveyKing 引擎” → “统一考试引擎”
- [x] 删除未使用常量 `QUIZ_TYPE_LABEL`；`v12.js` / `v12.css` 顶部维护版本标识更新为 v1.4.0
- [x] 清理 `docs/MASTER-PLAN.md` 中残留的 v1.0 历史 `[~]` / `[ ]` 快照描述，避免与后续全勾状态矛盾

## 2. 后端模块化

- [x] 从 `index.js` 抽出题库纯函数到 `src/question-utils.js`（题型常量、难度/填空/计算/代码配置校验与归一化、`examLocalAutoCorrect`、`examReferenceText`、题型统计）
- [x] `index.js` 改为解构 require 引入，删除内联重复实现；行数由 9395 降至约 9136
- [x] `examLocalAutoCorrect` 兼容计算题对象答案 `{value,tolerance}`（防御性修复，避免直接传入归一化结果时判错）
- [x] `scripts/smoke-modules.js` 增加 `question-utils.js` 导出检查并通过

## 3. 前端模块化与首屏瘦身

- [x] 抽出 `learn-store.js`（学习进度读写、账号合并去重、服务端同步、课程图谱、实验卡与进度统计），`app.js` 只保留实例化
- [x] 新增 `vendor-loader.js`（`tf/echarts/codemirror/hls/flv` 单次按需加载、30 秒超时、失败清理、并发复用）
- [x] `index.html` 移除 5 个重型 `<script>`（tf、echarts、codemirror、hls、flv），首屏仅保留 7 个经典 `defer` 脚本 + 1 个 module 入口
- [x] 接入懒加载：代码编辑器（`enhanceCodeEditors` + `openCodeRunner` 等待加载后打开）、直播（hls）、回放（flv）、学生/教师分析图（echarts）、深度学习真实训练（tf）、学习工具箱（tf）
- [x] 修复懒加载引入的交互回归：`openCodeRunner` 不再因编辑器未预加载直接报错，而是加载完成后自动打开
- [x] `sw.js` 升级缓存 `studyflow-v1.4.0-1`，预缓存加入 `/learn-store.js`、`/vendor-loader.js`，移除重型库/Three/星云等，运行时缓存兜底
- [x] 静态资源缓存策略：`/vendor/`、`/assets/`、`/icons/` 一周强缓存 + stale-while-revalidate；其余入口 `no-cache`
- [x] `scripts/ci-studyflow.sh` 增加新前端模块 `node --check`
- 边界：`index.js`（约 9136 行）仍为路由集合，本轮已抽出题库纯函数；“按路由继续拆分 index.js”留作下一轮独立计划，不在本轮虚报为已完成。

## 4. 测试与版本

- [x] 新增 `test/v1.4.test.js`：题库纯函数、学习进度仓储、重型库按需加载/预缓存清除、旧品牌清理与静态缓存
- [x] 更新受懒加载影响的旧断言（SW/首屏脚本数），保留“所有经典脚本必须 defer”
- [x] 后端单测 63/63、AI 引擎 12/12、`ci-studyflow.sh` 通过
- [x] 版本号全链路升 1.4.0：server/ai-engine `package.json`+lock、知识追踪/学习者记忆/掌握路径版本、AI 引擎 `ENGINE_VERSION`、Android Manifest/UA/构建脚本
- [x] 重新构建 Android 1.4.0 APK（同签名），更新 `download/studyflow-android.apk` 与 `version.json`（size 20990，sha256 `43242a0d…`）

## 5. 生产部署与真实验收

- [x] 部署前备份生产数据库
- [x] 同步源码 + `package.json`/lock 进容器并 commit 镜像，`--profile clamav` 重建 integration / ai-engine
- [x] `/api/health` 返回 1.4.0 / schema 2；AI 版本 1.4.0；静态缓存头正确
- [x] 首屏不再请求 tf/echarts/codemirror/hls/flv；按需触发 echarts（分析页）、codemirror（代码运行弹窗）、tf（深度学习 realtf 与工具箱）真实可用
- [x] 生产 Playwright 12/12 通过
- [x] 截图 `docs/screenshots/v140/`：学员首页、深度学习真实训练、工具箱、教师分析图、手机首页
- [x] 更新 `studyflow-healthcheck.sh` 默认 `EXPECT_VERSION=1.4.0` 并同步生产，巡检 fail=0
- [x] 提交、打 tag `v1.4.0`，GitHub/Gitee/GitCode 三端 main + tag 同步
- [x] 更新项目记忆卡与验收文档
