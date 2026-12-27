# v0.10.0 · 默认亮色「晨光天文台」主题与移动端适配

日期：2026-12-27　线上：https://study.badhope.top　版本：0.10.0 / schemaVersion 1

## 背景

v0.8.0 的深墨绿夜间天文台视觉被用户反馈「默认太暗、手机上看不清怎么进」。本轮把学习中心、3D 知识星图、课时阅读器、7 个深度学习交互实验室、学员 / 教师学习分析全部改为**默认亮色晨光天文台**，夜间模式保留为顶栏一键切换；同时补齐手机端导航与防溢出。

## 改动内容

### 1. 默认亮色主题
- 新增浅色星云贴图 `integration/web/assets/nebula-light.webp`（1600×900，晨光暖白与淡青星云），替换默认页面背景。
- `integration/web/app.js` 新增主题偏好 `studyflow_obs_theme_v1`：首次访问默认 `light`，`setObsTheme(true)` 同时挂 `theme-observatory` + `theme-observatory-light`；顶栏与公开页新增「☾ 夜间 / ☀ 日间」切换按钮，切换后重渲染路由以重新挂载 WebGL 星图 / 主视觉；登录页与工作台保持原纸面主题。
- `integration/web/app.css` 追加完整晨光亮色覆盖：亮色星云雾面顶栏、象牙白玻璃卡、深墨绿高对比文字、青绿主按钮、浅色课程列表 / 节点详情 / 课时列表 / 分析卡片 / 阅读器 / 测验 / 7 个实验；并声明 `color-scheme: light` 与 `accent-color`，让原生滑块、表单在亮色下正常显示。
- 保留夜间模式：同一切换键切回 `theme-observatory-dark`，上次选择存 `localStorage`，刷新后保持。

### 2. 3D 知识星图与课程主视觉亮色适配
- `integration/web/star-map.js` 新增 `themePalette(THREE)`：亮色下使用 `NormalBlending`、深饱和掌握状态色（已掌握 `#0b8a72` / 学习中 `#bd6c12` / 未开始 `#5d7895`）、浅色边线、轨道、粒子与更柔和的光照；暗色保留原 Additive 发光外观。
- 课程中心 3D 神经网络主视觉同步按当前主题取色；切换主题后重挂载，星图拖动 / 缩放 / 射线点击 / 自动旋转 / 重置视角全部可用；WebGL 不可用时仍回退为可点击知识点列表。

### 3. 深度学习 7 个交互实验室亮色适配
- `integration/web/dl-viz.js` 新增 `isLightTheme()`：优化器对比 Canvas 与训练循环 Canvas 按主题重绘背景、等高线、网格、坐标文字与曲线颜色；神经元实验连线 / 节点内联色与 CNN 输出特征图色阶在亮色下改为深青绿 / 琥珀，避免白底看不清。
- 其余实验沿用 CSS 变量与亮色覆盖；手机端 CNN 仍为上下排布大触控网格。

### 4. 移动端
- 390px 宽度下公网学习页新增底部毛玻璃快捷导航（课程中心 / 资源中心 / 登录）；登录后学习页底部导航变为 4 项（课程 / 分析 / AI 助手 / 资源）；资源中心公开页同步保留底部导航，避免手机端无返回课程入口。
- 登录态顶栏在手机端只保留头像（隐藏用户名文本），顶栏不再溢出；桌面端导航链接 / 品牌副标强制单行，窄屏自动收起外部平台入口，修复文字竖排换行。
- 手机学习路径：浏览器打开 `https://study.badhope.top/#/learn`（或 `h5.study.badhope.top`）→ 进入深度学习核心课 → 可看 3D 星图、读 7 节课、动手做 7 个实验、看 `#/analysis` 学习分析；也可从学习中心底部「安卓端下载」安装 APK（`/download/studyflow-android.apk`）。

### 5. 缓存与版本
- 版本统一 0.10.0：`integration/server/package.json`、`integration/server/package-lock.json`、`apps/ai-engine/package.json`、`apps/ai-engine/package-lock.json`、`apps/ai-engine/src/server.js`、`apps/ai-engine/test/engine.test.js`。
- Service Worker 缓存名升级 `studyflow-v0.10.0-1`，预缓存列表加入 `/assets/nebula-light.webp`，旧缓存自动清理。

## 验收（真实公网 Playwright，2026-12-27）

### 默认亮色与主题切换 50 / 50
- 新访客默认 `theme-observatory-light`、背景含 `nebula-light.webp`、`color-scheme: light`；桌面零溢出。
- 点击切换按钮进入 `theme-observatory-dark`、按钮变「☀ 日间」、偏好写入 `localStorage` 且刷新后保持；再次点击回到亮色。
- 课程页亮色 3D 星图已挂载、舞台使用晨光星云、`selectSilent` API 存在；课时页滑块亮色 `color-scheme` 正确；注意力实验点词更新 query。
- 手机 390px：公开学习页底部导航 3 项可点击跳转资源中心并返回；资源中心底部导航保留；7 节课全部零横向溢出；手机登录态顶栏不溢出、底部导航 4 项、点击「分析」真实打开学习分析并高亮。
- 桌面登录态学习分析：顶栏所有链接单行、品牌副标单行、页面零溢出；桌面 / 手机 pageerror 0。

### 3D 星图亮色交互 9 / 9
- 真实鼠标拖拽改变 yaw / pitch；滚轮缩放 zoom 增大；点击节点 `n6`（优化器 Momentum / Adam）详情卡正确切换；自动旋转按钮切换；切到夜间主题后星图仍可挂载；手机触摸拖拽改变视角、零溢出、pageerror 0。

### 回归
- v0.9.0 全套 7 个交互可视化实验室 50 / 50 继续通过（含手机 7 节实验页零溢出）。
- 引擎单测 12 / 12。

## 截图（docs/screenshots/v10/）

- `v10-learn-light-desktop.png`：默认亮色课程中心桌面端
- `v10-star-light-desktop.png`：亮色 3D 知识星图课程页
- `v10-lesson-attention-light-desktop.png` / `v10-lab-attention-light-desktop.png`：亮色课时阅读器与注意力热力图
- `v10-lab-optimizer-light-desktop.png`：亮色优化器对比实验
- `v10-learn-light-mobile.png`：手机公开学习页（底部 3 项导航）
- `v10-star-light-mobile.png`：手机 3D 知识星图
- `v10-lesson-light-mobile.png` / `v10-lab-cnn-light-mobile.png`：手机课时阅读器与 CNN 实验室
- `v10-learn-auth-light-mobile.png` / `v10-analysis-light-mobile.png`：手机登录态学习中心与学习分析（底部 4 项导航）
- `v10-analysis-auth-light-desktop.png`：桌面登录态学习分析（亮色 3D 星座）
- `v10-star-dark-desktop.png`：切回夜间模式后的 3D 星图（夜间模式保留验证）
