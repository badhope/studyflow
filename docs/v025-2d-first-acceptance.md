# v0.25.0 验收：去伪 3D、2D 优先，保留可选知识星图

> 状态：**已做完并上线**（2026-12-30）。线上 `https://study.badhope.top`，版本 `0.25.0` / `schemaVersion 1`，SW `studyflow-v0.25.0-1`（67 条预缓存）。
> 计划：`docs/v025-2d-first-plan.md`。基线：v0.24.0（`3834f572`）。

## 1. 本版改动一览

| 模块 | 落地内容 | 关键文件 |
|---|---|---|
| 课程中心首屏 | 删除 Three.js 3D 神经网络球 `hero-orb.js` 及挂载代码；改为内联 2D SVG 神经网络示意图（输入 3 / 隐藏 4 / 输出 2，高亮前向路径）与「读一节 → 动手实验 → 自测巩固」三步学习路径 | `integration/web/app.js`、`app.css`；删除 `integration/web/hero-orb.js` |
| 深度学习课时 | 删除每节课顶部的 3D 动态剧场 `dl-scenes.js` 及挂载代码；`#lesson-viz` 改为单一 2D 实验室头部（「本节交互实验室 · 0X」+ 标题 +「2D 交互」徽标）直接挂 `data-dl-viz` 2D 实验室 | `integration/web/app.js`、`app.css`；删除 `integration/web/dl-scenes.js` |
| 2D 实验室 | 7 节深度学习 2D 实验室全部保留：前向传播 / 反向传播 / 优化器 / CNN 卷积与 TinyCNN / Transformer 注意力矩阵·层数·自回归采样 / 训练循环 / 混淆矩阵；Transformer 2D 矩阵 5 行、因果遮罩、1–3 层与采样完整可用 | `integration/web/dl-viz.js`、`dl-attention.js`、`dl-cnn.js` |
| 知识星图（三处） | 保留 3D 星盘，但 `autoRotate=false` 默认不自动旋转；工具栏新增「▤ 2D 列表 / ✦ 3D 星图」切换；2D 模式隐藏 3D 画布与旋转/缩放/布局/拖拽控件，显示 15 个知识点的可点选列表；点选同步详情与 `.selected` 高亮；搜索框在 2D 模式实时过滤列表；`≤640px` 窄屏默认 2D | `integration/web/tutor-3d.js`、`app.js`、`app.css` |
| AI 导师图谱 | 面板新增「▤ 2D 图谱 / ✦ 3D 星盘」切换；`aiState.tutorView` 桌面默认 `3d`、手机默认 `2d`；`#ai-tutor-graph-stage` 用 `is-2d / is-3d / tutor-3d-failed` 切换 `.tutor-3d-mount` 与已有的 SVG `.tutor-3d-fallback` | `integration/web/app.js`、`app.css` |
| 清理 | 删除 `.hero-orb`、`.orb-caption`、`.dl-3d-*`、`.dl3d-*` 死 CSS（约 11KB）；`sw.js` 预缓存移除 `/hero-orb.js`、`/dl-scenes.js`；`dl-attention.js` 注释改为仅服务 2D；分析与 AI 导师文案去掉「3D 学习分析 / 3D 学习画像 / 3D 星盘查漏补缺」 | `integration/web/app.css`、`sw.js`、`dl-attention.js` |

## 2. 本版修掉的错误

1. **2D 星图列表继承 3D 星云暗角**：`star-map-stage` 的 `::after` 径向暗角与 `star-3d-stage` 的内阴影 `box-shadow` 在 2D 列表下仍生效，列表像陷在灰黑相框里 → 2D 视图隐藏 `::after` 并覆盖 `box-shadow`，亮色主题改为干净白底卡片。
2. **2D 列表点选高亮不同步**：原先 `mapCtrl.selectSilent(id)` 在 2D 模式仍被调用且不更新列表项 → 改为先同步 `.star-fallback-node.selected`，3D 控制器存在时再 `selectSilent`；三处星图（课程 / 我的分析 / 教师分析）统一修正。
3. **手机星图仍默认 3D**：`<=640px` 改为默认进入 2D 列表（用户仍可手动切 3D）。
4. **自动旋转按钮文案与状态不一致**：统一为开启时「❚❚ 暂停旋转」、关闭时「⟳ 自动旋转」，初始默认关闭。
5. **AI 导师图谱只有 3D 一条路**：补 2D/3D 切换，WebGL 失败或手机端可直接看 SVG 图谱。

## 3. 验收结果

| 项 | 结果 |
|---|---|
| 后端单测 `cd integration/server && npm test` | **25 / 25** |
| AI 引擎单测 `cd apps/ai-engine && npm test` | **12 / 12** |
| 生产真实域名 Playwright `/tmp/sf-v25-test/test_v25.py` | **55 / 55 PASS**（0 fail；0 个 5xx；桌面学员 / 教师 / 手机三端零 pageerror、零 console error） |
| 生产健康 `GET /api/health` | `version 0.25.0`、`schemaVersion 1` |
| Service Worker `/sw.js` | `studyflow-v0.25.0-1`，67 条预缓存；不含 `hero-orb.js`、`dl-scenes.js` |
| 旧 3D 资源 | `/hero-orb.js`、`/dl-scenes.js` 均 404；容器内已删除 |
| 2D 实验室 | 7 节深度学习课全部渲染；无 `.dl-3d-stage` / `.dl-3d-canvas`；Transformer 矩阵 5 行、1–3 层、采样可用；TinyCNN 正常 |
| 知识星图 | 桌面默认 3D、自动旋转关闭、按钮文案正确；切 2D 后 15 个知识点可见、点选更新详情与高亮、搜索「注意力」过滤、清空恢复 15 个；切回 3D 正常 |
| 学习分析 / 教师分析 / AI 导师 | 三处星图默认不自动旋转；我的分析与教师分析可切 2D；AI 导师桌面 3D ↔ 2D 可切，手机默认 2D |
| 手机 390×844 | 课程中心 2D 主视觉、课时 2D 实验室、星图默认 2D、AI 导师默认 2D、基础课纯 2D，全部零横向溢出 |
| 截图 | 11 张实拍 WebP 入库 `docs/screenshots/v25/` |
| 验收数据 | 本轮只读与登录，无业务测试数据写入；仅产生登录事件，无需清理业务表 |
| 版本与发布 | 版本统一 `0.25.0`；三端 main + tag `v0.25.0`；生产 `/opt/studyflow/repo` 已同步并删除旧 3D 文件 |

### Playwright 覆盖明细（55 项）

- **版本 / 登录 / 旧资源（5）**：学员与教师真实登录；健康接口 `0.25.0`；SW `studyflow-v0.25.0-1` 且移除旧预缓存；`/hero-orb.js`、`/dl-scenes.js` 404。
- **课程中心（3）**：无 `#learn-hero-orb`、无 hero canvas；文案为「2D 学习路径」且不含「3D 剧场」；三步路径 3 项可见。
- **基础课程（3）**：Python 零基础起步 / 用 AI 学会学习 / 数据分析第一课均无 canvas、无 3D、无 `.dl-viz-section`。
- **深度学习 7 节课（8）**：每节无 `.dl-3d-stage` / `.dl-3d-canvas`，`#lesson-viz .dl-viz-slot` 有 2D 实验室、头部含「本节交互实验室」与「2D 交互」；Transformer 2D 矩阵 5 行且无 3D 舞台。
- **知识星图（16）**：桌面默认 3D、默认不旋转、按钮文案正确；切 2D 后列表可见、3D canvas 隐藏、3D 专用控件隐藏、按钮变「✦ 3D 星图」；列表 15 个知识点；点选「注意力与 Transformer」更新详情且高亮同步；搜索过滤后可见数小于 15；清空恢复 15；切回 3D 后 canvas 可见。
- **三处星图与 AI 导师（8）**：我的学习分析、教师班级分析默认不自动旋转且可切 2D 列表；AI 导师桌面默认 3D、可切 2D（按钮变「✦ 3D 星盘」）、可切回 3D（按钮变「▤ 2D 图谱」）。
- **手机 390×844（8）**：课程中心无 canvas 且零溢出；课时无 3D 舞台且零溢出；星图默认 `star-2d-view`、列表可见且 3D 隐藏、按钮提示「✦ 3D 星图」、零溢出；AI 导师默认 2D 且零溢出；基础课纯 2D 零溢出。
- **全程错误（3）**：学员桌面 / 教师桌面 / 手机端零 pageerror、零 console error、无 5xx。

## 4. 实拍截图（`docs/screenshots/v25/`）

| 文件 | 说明 |
|---|---|
| `v25-learn-home-2d.webp` | 课程中心 2D 学习路径主视觉 |
| `v25-basic-course-2d.webp` | 基础课程纯 2D 阅读页 |
| `v25-lesson-transformer-2d.webp` | Transformer 课时 2D 注意力实验室（无 3D 剧场） |
| `v25-lesson-cnn-2d.webp` | CNN 课时 2D 实验室（含 TinyCNN） |
| `v25-star-3d-desktop.webp` | 桌面知识星图默认 3D（不自动旋转） |
| `v25-star-2d-list.webp` | 桌面知识星图切 2D 列表（干净白底卡片） |
| `v25-ai-tutor-2d.webp` | AI 导师 2D 图谱 |
| `v25-mobile-learn-home.webp` | 手机课程中心 2D 主视觉 |
| `v25-mobile-lesson-2d.webp` | 手机 Transformer 2D 实验室 |
| `v25-mobile-star-2d.webp` | 手机知识星图默认 2D 列表 |
| `v25-mobile-ai-tutor-2d.webp` | 手机 AI 导师默认 2D 图谱 |