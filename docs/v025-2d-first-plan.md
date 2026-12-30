# v0.25.0「去伪 3D，2D 优先」改版计划

> 状态：已全部完成并上线（验收见 `docs/v025-2d-first-acceptance.md`）。
> 基线：v0.24.0（commit `3834f572`）。
> 触发：用户提出「基础课程用 2D 还是 3D，怎么方便直观怎么来，不要搞得花里胡哨」「有的东西根本没有必要上 3D，不要强行上」。

## 1. 改版原则

1. **讲解与练习优先 2D**：文字、公式、向量/矩阵热力图、概率条、表格、代码、可运行 Notebook，这些内容用 2D 更直观、可读、可交互，不再给每节课套 3D 剧场。
2. **3D 只留给真正需要空间感的知识星图**：知识图谱本身有先修关系与章节聚类，3D 星盘有价值；但默认不自动旋转，提供 2D 列表切换，手机默认 2D。
3. **不删能力，只换呈现**：v0.23–v0.24 做的 Transformer 多头注意力 / 注意力矩阵 / 1–3 层堆叠 / 自回归采样、TinyCNN、MLP 层数噪声、Notebook、知识追踪等 2D 实验室全部保留且可正常渲染。
4. **旧资源彻底清理**：删掉 `hero-orb.js`、`dl-scenes.js` 与对应死 CSS，Service Worker 预缓存同步移除，生产与仓库都不留旧 3D 文件。

## 2. 改版矩阵

| 位置 | v0.24.0 旧呈现 | v0.25.0 新呈现 | 理由 |
|---|---|---|---|
| 课程中心 `#/learn` 首屏 | Three.js 3D 神经网络球（`hero-orb.js`） | 内联静态 2D SVG 神经网络示意图（输入 3 / 隐藏 4 / 输出 2，高亮一条前向路径）+「读一节 → 动手实验 → 自测巩固」三步学习路径 | 首屏需要一眼看懂「学什么、怎么学」，不需要装饰性 WebGL |
| 深度学习 7 节课 `#lesson-viz` | 每节课顶部先挂 3D 动态剧场，再挂 2D 实验室（`dl-scenes.js`） | 去掉 3D 剧场，只保留单一 2D 交互实验室头部（eyebrow「本节交互实验室 · 0X」+ 标题 +「2D 交互」徽标），下方直接渲染 2D 实验室 | 避免同一知识点先看一遍 3D 演出再看 2D 实验，信息重复且拖慢首屏 |
| 3 门基础课（Python 零基础起步 / 用 AI 学会学习 / 数据分析第一课） | 本来无 3D | 保持正文 + 可运行代码 + 自测的纯 2D 阅读页 | 基础课以读、跑、练为主，不需要强行上 3D |
| 7 个深度学习 2D 实验室 | 在前向 / 反向 / 优化器 / CNN / 注意力 / 训练循环 / 混淆矩阵 | 全部原样保留并作为课时主实验区；Transformer 2D 矩阵、层数、采样、TinyCNN 联动全部保留 | 交互数值和可解释性都在 2D 面板里 |
| 知识星图（课程 / 我的学习分析 / 教师班级分析） | 默认 3D 星盘 + 自动旋转，没有 2D 视图 | 保留 3D 星盘，但 `autoRotate=false` 默认不转；工具栏新增「▤ 2D 列表 / ✦ 3D 星图」切换；2D 模式显示可点选知识点列表、隐藏 3D 专用控件，搜索框同步过滤列表；`≤640px` 窄屏默认 2D | 3D 有价值但不该强制、不该晃眼；列表在手机和查漏补缺时更快 |
| AI 导师知识图谱 | 只有 3D 星盘（WebGL 失败才降级 2D） | 面板新增「▤ 2D 图谱 / ✦ 3D 星盘」切换；桌面默认 3D、手机默认 2D；2D 使用已有 SVG 知识点图 | 让对话带学场景可快速看强弱项，不被 WebGL 绑定 |

## 3. 知识星图 2D 模式交互

- 三处星图（`#course-star-map`、`#profile-star-map`、`#teacher-star-map`）统一支持：
  - `[data-star-action="view2d"]` 按钮文案在 2D 模式为「✦ 3D 星图」，3D 模式为「▤ 2D 列表」。
  - 2D 模式给舞台加 `star-2d-view`：隐藏 `.star-3d-mount` 与缩放/布局/拖拽/自动旋转控件，显示 `.star-map-fallback` 网格列表。
  - 点选列表项同步右侧详情与 `.selected` 高亮；搜索框按名称/描述实时过滤，清空恢复全部 15 个知识点。
  - 2D 列表下不再继承 3D 星云的暗角 `::after` 与内阴影 `box-shadow`，默认亮色主题是干净白底卡片。
- 窄屏 `<=640px` 默认进入 2D；仍可手动切回 3D。

## 4. 删除与清理清单

- 删除 `integration/web/hero-orb.js`、`integration/web/dl-scenes.js`，移除 `app.js` 中 `mountHeroOrb/disposeHeroOrbs/mountDeepLearningScene/disposeDeepScenes` 引用。
- 删除 `app.css` 中 `.hero-orb`、`.orb-caption`、`.dl-3d-*`、`.dl3d-*` 死样式（约 11KB）。
- `sw.js` 缓存名 `studyflow-v0.25.0-1`，预缓存 67 条（移除 `/hero-orb.js`、`/dl-scenes.js`）。
- `dl-attention.js` 注释改为仅服务 2D 实验室；分析 / AI 导师文案中的「3D 学习分析 / 3D 学习画像 / 3D 星盘查漏补缺」改为「学习分析 / 知识星图」。

## 5. 版本与验收标准

- 版本统一 `0.25.0`：`integration/server/package.json` / lock、`apps/ai-engine/package.json` / lock、`ENGINE_VERSION`、知识追踪 / 学习记忆 / 掌握路径的 `version` 字段与对应测试断言、`sw.js`。
- 后端单测 25 / 25，AI 引擎单测 12 / 12。
- 生产真实域名 Playwright：课程中心 2D 主视觉无 canvas；三门基础课无 canvas；7 节深度学习课均无 3D 舞台且 2D 实验室渲染；Transformer 2D 矩阵功能完整；三处星图与 AI 导师 2D/3D 切换、2D 点选/高亮/搜索过滤正常；桌面星图默认不自动旋转；手机 390×844 课程中心 / 课时 / 星图 / AI 导师 / 基础课零溢出且星图与 AI 导师默认 2D；全程零 pageerror / 零 console error / 无 5xx。
- 旧 `/hero-orb.js`、`/dl-scenes.js` 返回 404；`/api/health` 为 `0.25.0`；`/sw.js` 为 `studyflow-v0.25.0-1`。
- 11 张实拍截图入库 `docs/screenshots/v25/`；文档、git 提交、`v0.25.0` 标签与三端 main 同步；生产 `/opt/studyflow/repo` 同步并删除旧 3D 文件。