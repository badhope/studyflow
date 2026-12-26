# v0.8.0 深墨绿夜间天文台 · 真实 WebGL 3D 知识星图

> 日期：2026-12-27 · 线上：https://study.badhope.top · 版本：0.8.0 · schemaVersion：1

## 设计路径

v0.7.0 的知识图谱是 2D SVG 平面图，被用户指出“太简陋的星图”。本轮先给出四张高保真示意图（保存在 `docs/design/mockups-v080/`），确认方向后再按图实装：

| 示意图 | 页面 | 文件 |
|---|---|---|
| 知识星图（桌面） | 课程知识星图 | `docs/design/mockups-v080/knowledge-star-map.webp` |
| 学习分析（桌面） | 学员 / 教师用户分析 | `docs/design/mockups-v080/learning-analysis.webp` |
| 课程中心（桌面） | 内置课程中心 | `docs/design/mockups-v080/course-center.webp` |
| 手机星图 | 手机端知识星图 | `docs/design/mockups-v080/mobile-star-map.webp` |

**注意：示意图只是方向稿，不是线上效果。** 线上是真实 WebGL 渲染，验收截图均为无注入的真实页面实拍。

## 这次做了什么

### 1. 真实 3D 引擎（Three.js / WebGL）

- 本地 vendor：`integration/web/vendor/three.module.min.js`（Three.js r160，MIT，附 `three.LICENSE`），不依赖外部 CDN，动态 `import()` 加载；
- 新模块：`integration/web/star-map.js`，导出 `mountKnowledgeStarMap`、`mountHeroOrb`、`disposeStarMaps`；
- 15 个知识点节点为真实 3D 球体（发光材质 + 内核 + 光晕 Sprite + 轨道细环），18 条先修连线为真实 3D 曲线管 + 沿边流动的微光脉冲；
- 节点按课程顺序分布到椭圆螺旋星云三维空间，背景为星盘轨道环、远近两层星尘粒子、星云贴图（`integration/web/assets/nebula-bg.webp`，由 AI 生成的无文字深空贴图，用于 CSS / 舞台背景，并按用户建议保留“3D 细节不足时可继续用生成贴图补强”的资产路径）；
- 真数据绑定：`statusOf(node)` 读取真实课时进度与自测成绩，三态着色（翡翠绿已掌握 / 暖金学习中 / 冷灰蓝未开始）。

### 2. 交互能力（全部真实可用）

- 鼠标 / 手指拖动旋转星图（3D 组旋转 + 阻尼平滑）；
- 滚轮 / 手机双指捏合缩放（相机 dolly 0.72×–2.4×）；
- 真实射线拾取（Raycaster）：点击 3D 节点选中、弹出节点悬浮标签、右侧玻璃详情面板联动（知识点说明、先修 / 关联节点、掌握状态、进入课时、问 AI 助教）；点击关联节点可继续跳选；
- 悬停节点显示 tooltip（名称 / 状态 / 课次），鼠标指针变手型；
- 工具栏按钮：自动旋转 / 暂停旋转、放大、缩小、重置视角；
- 教师班级图谱点击节点显示「x / N 名参与学员已掌握」；
- 每次切页自动 `dispose`（取消动画、解绑事件、释放几何 / 材质 / 渲染器 WebGL 上下文），避免 WebGL 上下文泄漏；
- 页面不可见时暂停渲染；`prefers-reduced-motion` 默认关闭自动旋转。

### 3. 课程中心主视觉

- `#/learn` 重做为深墨绿夜间天文台课程中心：左侧大标题 + 3D 神经网络星云主视觉（`mountHeroOrb` 真实 WebGL 球阵、中心核、轨道环、流动脉冲、星尘），右侧 / 下方为玻璃课程列表（4 门课程、进度条、深度核心课特色标记）与 AI 助教玻璃面板；
- 课程目录与深色主题一致，所有入口保持原有路由与功能。

### 4. 3D 知识星图页面（课程详情）

- `#/learn/deep-learning`：左栏课程进度玻璃卡（课时 x/7、知识点 x/15、自测正确率、图例），中间 3D 星图舞台，右侧选中节点详情卡；
- 底部四个视角控制按钮 + 操作提示；
- 下方课程目录 7 节深色行卡片；「让 AI 助教规划学习顺序」保留。

### 5. 学员 / 教师学习分析 3D 化

- 学员 `#/analysis`：4 个大数字玻璃统计卡 + 个人 3D 知识星图 + 选中知识点详情联动 + 下一步建议 / 薄弱知识点 / 其他课程进度；
- 教师 `#/analysis`：班级统计卡 + 班级 3D 知识星图（按班级掌握人数着色，≥60% 参与学员掌握记已掌握）+ 选中节点班级掌握详情 + 班级薄弱点 + 每位学员画像卡（4/7、64%、9/15 等真实数据）；
- 保留 AI 补弱计划 / 班级补弱建议预填入口。

### 6. 课时阅读器统一深色主题

`#/learn/<course>/<lesson>` 同步深空玻璃视觉：大标题、知识点标签、深色代码块与复制按钮、关键点卡片、深色自测卡片（答对 / 答错状态、解析）、操作按钮；保持大字号、宽松行距与低密度阅读体验。

### 7. 版本、PWA 与离线资源

- 版本统一 `0.8.0`（integration/server、ai-engine、ENGINE_VERSION、引擎测试）；
- Service Worker 缓存升级 `studyflow-v0.8.0-1`，PRECACHE 新增 `/star-map.js`、`/vendor/three.module.min.js`、`/assets/nebula-bg.webp`；
- WebGL 不可用 / 动态 import 失败 / WebGL 上下文丢失：课程中心显示 CSS 发光球回退，星图舞台切换为可点击的 15 个知识点列表（仍能选择节点并更新详情），控制按钮隐藏，不白屏、不报错。

## 验收结果

- 线上 `GET /api/health` → `ok: true, version: "0.8.0", schemaVersion: "1"`。
- 公网 Playwright 真实 WebGL 验收 **47 / 47 通过**（`--enable-webgl --use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader` 确保 headless 有 WebGL）：
  - 课程中心：深色主题、WebGL 主视觉 canvas 真实创建且有尺寸、4 门课程、进入知识星图；
  - 课程 3D 星图：15 个可访问兜底节点、真实控制器、自动旋转开关、**真实鼠标点击画布上的 3D 节点 n4 射线命中并切换详情为「反向传播」**、选中悬浮标签、关联节点切换、拖动旋转 yaw/pitch 变化、滚轮缩放 zoom 增大、重置视角 zoom 回到 1、节点详情跳转对应课时；
  - 课时阅读器：深色玻璃卡片背景、标题 / 代码 / 2 道自测、答对提示、学完自动进入下一节；
  - 手机 390px：课程星图 3D 就绪、零横向溢出、舞台高度 ≥330、真实点击 3D 节点 n8 命中「卷积与池化」；
  - 学员分析：3D 星图就绪、4 张统计卡（4/7、64%、9/15）、点击 n4 选中已掌握节点、详情 AI 按钮跳转助手并写入预填；
  - 教师分析：3D 班级星图就绪、2 张学员卡片、点击 n4 显示班级掌握人数、学员卡片 4/7；
  - 手机学员 / 教师分析均零横向溢出；所有访问页面 `pageerror` 为 0。
- WebGL 禁用回退验证（`--disable-webgl --disable-webgl2`）：课程星图切换为可点击节点列表，控制按钮隐藏，点击列表仍可把详情从「神经元与感知机」切到「反向传播」；课程中心显示 CSS 球回退，无报错。
- Service Worker 单独验证：缓存 `studyflow-v0.8.0-1` 激活，含 `/star-map.js`、`/vendor/three.module.min.js`、`/assets/nebula-bg.webp`。
- 引擎单测 12 / 12；前端模块 / 服务端语法检查通过。
- 截图：
  - `docs/screenshots/hub-v080-learn-home-desktop.png`
  - `docs/screenshots/hub-v080-course-star-map-desktop.png`
  - `docs/screenshots/hub-v080-lesson-reader-desktop.png`
  - `docs/screenshots/hub-v080-student-analysis-desktop.png`
  - `docs/screenshots/hub-v080-teacher-analysis-desktop.png`
  - `docs/screenshots/hub-v080-course-star-map-mobile.png`

## 边界与后续

- 生成图片当前作为星云背景贴图使用；3D 节点 / 连线 / 交互均为真实 WebGL 对象，不拿示意图冒充线上效果；
- WebGL 不可用环境自动降级为可点击知识点列表；
- 本轮统一深色天文台主题的页面：课程中心、课程知识星图、课时阅读器、学员 / 教师学习分析；登录页、教师 / 学员传统工作台、资源中心仍保留原纸面界面，后续可继续按同一视觉体系统一；
- 手机端 3D 星图已可用点击 / 拖动 / 双指缩放；低端机若出现帧率不足可继续优化节点数量与像素比。
