# v0.12.0 · AI 学习导师 3D 知识星盘

日期：2026-12-27　线上：https://study.badhope.top　版本：0.12.0 / schemaVersion 1

## 背景

v0.11.0 的 AI 学习导师知识图谱是平面 SVG，节点和连线偏工具化。用户提出：「那个知识图谱可以做成 3d 的样式吗？做的高级一点。」本轮只升级知识图谱的呈现与交互，不改变教师配置、掌握判定和分步带学接口。

## 做了什么

### 1. 真实 3D 知识星盘（`integration/web/tutor-3d.js`）
- 本地 Three.js r160（`vendor/three.module.min.js`），无外部 CDN / 网络依赖；导出 `mountTutorConstellation(container, opts)` 与 `disposeTutor3d()`。
- 场景：15 个知识点沿 3D 螺旋星盘排布，18 条先修关系用 `TubeGeometry` 发光弧线连接并带流动光脉；3 层虚线星盘轨道、远近星尘粒子、中心星云光晕与 PMREM 环境反射。
- 晶体节点：按状态分为已掌握（翡翠绿）/ 学习中（琥珀）/ 未开始（雾蓝），20 面切面晶体 + `MeshPhysicalMaterial` clearcoat 环境反射 + 内核微光 + Additive 光晕 + 环绕星轨；选中节点叠加琥珀双环与 HTML 焦点标签。
- 视觉：页面整体保持默认亮色，3D 星盘是一块深青「观测窗」——复用 `assets/nebula-bg.webp` 深空星云贴图并加深青径向暗角，让发光晶体与先修光脉有足够对比，避免浅底发白。

### 2. 真实交互
- 桌面：拖动旋转（yaw / pitch 阻尼）、滚轮缩放、悬停节点显示 tooltip、点击节点聚焦、右下角放大 / 缩小 / 重置 / 自动旋转按钮。
- 移动端：单指旋转、双指捏合缩放、点选节点；390px 视口无横向溢出，3D 舞台 308×322，提示收束为「单指旋转 · 双指缩放」。
- 相机按舞台宽高比自适应景别，保证 15 个节点完整落在舞台安全区内；焦点标签按舞台边界夹取，不再被裁切。
- 点击/选点只局部更新「建议从这里开始」卡片、3D 选中态、折叠摘要与欢迎区，不重建整块面板、不重挂 WebGL；收起/展开、切换班级、离开路由时释放 WebGL 上下文与 RAF。

### 3. 降级与可访问性
- WebGL 不可用或上下文创建失败时，`tutor-3d-failed` 切换为浅色 2D SVG 兜底（15 个节点仍可点击聚焦），不是空白画布。
- 舞台带 `aria-label`，节点在兜底 SVG 中保留键盘 Enter / Space 聚焦操作；按钮都有可见文本/符号与悬停反馈。

### 4. 版本与缓存
- 版本统一 0.12.0：`integration/server/package.json` / lock、`apps/ai-engine/package.json` / lock / `src/server.js` / `test/engine.test.js`。
- Service Worker 缓存名升级 `studyflow-v0.12.0-1`，预缓存加入 `/tutor-3d.js`。
- README、`docs/v012-3d-knowledge-constellation.md` 与 `docs/screenshots/v12/` 实拍截图同步入库。

## 验收

- Playwright 真实公网端到端 **53 / 53**（`/tmp/sf-v12-e2e.py`）：
  - 桌面：WebGL canvas 挂载、DPR 渲染、15 节点全部在舞台安全区内、拖拽旋转 yaw / pitch、滚轮缩放、按钮缩放与重置、自动旋转开关与暂停/恢复、悬停 tooltip、点击选中并同步焦点标签与建议卡片、不重挂 canvas、收起/展开、路由往返重挂、零 pageerror、零横向溢出。
  - 移动端：3D 正常挂载、308×322 舞台、15 节点在安全区、触摸拖动旋转、按钮缩放、点击节点聚焦并更新建议、收起/展开、零横向溢出、零 pageerror。
  - 降级：禁用 WebGL 后显示 2D SVG，15 个节点可点击并更新建议卡片，零 pageerror。
- AI 引擎单元测试 **12 / 12** 通过。
- 截图 7 张入库 `docs/screenshots/v12/`：桌面 3D 星盘 / 拖拽旋转 / 收起态、手机 3D 星盘 / 收起态、WebGL 关闭降级态。

## 预览

- 桌面 3D 星盘：`docs/screenshots/v12/v12-tutor-3d-stage-desktop.png`
- 桌面拖拽旋转：`docs/screenshots/v12/v12-tutor-3d-rotated-desktop.png`
- 手机 3D 星盘：`docs/screenshots/v12/v12-tutor-3d-mobile.png`
- 手机收起态：`docs/screenshots/v12/v12-tutor-3d-mobile-collapsed.png`
- WebGL 降级 2D SVG：`docs/screenshots/v12/v12-tutor-3d-fallback.png`