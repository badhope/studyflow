# v0.14.0 · 全站统一 3D 知识星盘与离屏渲染优化

日期：2026-12-28　线上：https://study.badhope.top　版本：0.14.0 / schemaVersion 1

## 背景

v0.13.0 后自查发现两处明显问题：

1. **星图不统一**：AI 学习导师已使用「15 个知识点 15 种 3D 造型」的新星盘，但课程知识星图（`#/learn/deep-learning`）、我的学习分析（`#/analysis`）、教师班级分析（`#/analysis` 教师端）仍在使用旧版通用小球星图，同一门课在三个页面看到两套完全不同的视觉语言。
2. **离屏浪费渲染**：AI 导师星盘与课程 3D 剧场在滚动离开视口后仍持续渲染 WebGL，手机端尤其耗电；星盘焦点标签每帧重写 `innerHTML`。

本轮无后端数据变更，纯前端体验与性能优化。

## 做了什么

### 1. 三处星图统一到新版 3D 星盘引擎
- 新增 `mountUnifiedStarMap(stageEl, opts)`（`integration/web/app.js`）：把旧星图的 `nodes / edges / statusOf / initialSelectedId / onSelect` 适配为新版 `mountTutorConstellation`：
  - 自动把 `statusOf(node)` 映射为节点三态；节点保留章节造型与 7 色章节外环；
  - `onSelect` 回传 `(node, status)`，兼容教师端回调签名；
  - 使用 `showChrome: false` 隐藏新版内置小控制条，继续复用课程页 / 学习分析页原有的大号外部控制条（自动旋转 / 放大 / 缩小 / 重置视角）与提示文案；
  - WebGL 初始化失败时不破坏原有 2D 节点兜底，自动移除挂载容器并沿用 `.star-fallback-on` 节点列表。
- `tutor-3d.js` 对外补充 `selectSilent` 与 `getAutoRotate` 两个兼容方法；节点点击、侧栏关联节点跳转（`selectSilent`）、外部控制条均可驱动同一 3D 场景。
- 新增 `.star-map-stage.star-3d-stage` 深青观测窗样式（覆盖亮色主题下的浅色背景），与 AI 导师星盘和 7 节 3D 剧场保持同一视觉语言；页面其余区域仍为默认亮色。
- 课程页、我的学习分析、教师班级分析全部切换；渲染前补充 `disposeTutor3d()` 清理，切换班级 / 主题 / 路由不遗留 WebGL 上下文。

### 2. 渲染性能与细节
- **离屏暂停**：`tutor-3d.js` 与 `dl-scenes.js` 都接入 `IntersectionObserver`；滚出视口后停止动画更新与渲染，滚回视口自动恢复并重置时间基准。
- **标签缓存**：星盘焦点标签的 `innerHTML` 按内容缓存，仅在选中节点 / 状态变化时更新，避免每帧重复解析 DOM。
- 保留现有拖动旋转、滚轮 / 双指缩放、自动旋转、重置视角和 `prefers-reduced-motion` 行为。

### 3. 版本与缓存
- 版本统一 0.14.0：`integration/server/package.json` / lock、`apps/ai-engine/package.json` / lock / `src/server.js` / `test/engine.test.js`。
- Service Worker 缓存升级 `studyflow-v0.14.0-1`。

## 验收

- Playwright 真实公网端到端 **44 / 44** 通过：
  - 课程页：新版星盘挂载、15 节点全部在舞台内、真实点击更新侧栏详情、外部放大 / 自动旋转 / 重置、拖拽旋转、离屏暂停与回屏恢复、无内置重复控制条、零溢出、零 pageerror。
  - 我的学习分析：新版星盘挂载、15 节点、点击更新右侧知识点详情、零溢出、零 pageerror。
  - 教师班级分析：新版星盘挂载正常、零 pageerror。
  - AI 学习导师：新版星盘未回归（15 节点、注意力射线标签、离屏暂停 / 回屏恢复）；课程 3D 剧场：在屏推进 / 离屏暂停 / 回屏恢复、2D 实验室保留。
  - 手机 390px：课程页与学习分析星图适配、15 节点在舞台内、无横向溢出、外部控制条可见、零 pageerror。
  - 禁用 WebGL：课程页与学习分析降级 2D 节点列表并可点击更新详情；课时页降级提示且 2D 实验室可用；零 pageerror。
- AI 引擎单元测试 **12 / 12** 通过。
- 5 张实拍截图入库 `docs/screenshots/v14/*.webp`：课程星图桌面 / 手机、学习分析星图桌面 / 手机、教师班级分析星图。

## 预览文件

- `docs/screenshots/v14/v14-course-star-map.webp`
- `docs/screenshots/v14/v14-analysis-star-map.webp`
- `docs/screenshots/v14/v14-teacher-analysis-star-map.webp`
- `docs/screenshots/v14/v14-course-star-map-mobile.webp`
- `docs/screenshots/v14/v14-analysis-star-map-mobile.webp`