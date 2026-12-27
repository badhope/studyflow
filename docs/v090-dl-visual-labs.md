# v0.9.0 深度学习核心课 · 7 个交互可视化实验室

> 日期：2026-12-27 · 线上：https://study.badhope.top · 版本：0.9.0 · schemaVersion：1

## 这次做了什么

在 v0.8.0 的 3D 知识星图基础上，把「深度学习核心课」7 节课各自配上一个**可动手操作的交互可视化实验室**，直接嵌入课时阅读器标题与正文之间；课程详情页新增「7 个可以动手拖的实验」入口条，每张卡片直达对应课时；课程目录每行标注「交互实验」。

新模块：`integration/web/dl-viz.js`（纯原生 SVG / Canvas / HTML 交互，无新增外部依赖）；样式追加在 `integration/web/app.css`；在 `integration/web/app.js` 的 `renderLearnLesson` 中挂载与销毁，`route()` 切页自动 `disposeDeepViz()` 释放所有计时器 / 动画帧 / 监听器。

## 7 个实验室

| 课次 | 实验室 | 可视化内容 | 可操作交互 |
|---|---|---|---|
| 第 1 课 | 神经元与激活函数 | SVG 多层感知机：2 输入 → 3 隐藏 → 1 输出，按权重大小/正负着色连线并流动 | 拖动 x₁ / x₂；切换 ReLU / Sigmoid / Tanh；清零 / 对称输入预设；实时显示隐藏值、logit、输出概率与概率条 |
| 第 2 课 | 损失函数与反向传播 | SVG 交叉熵损失曲线（x 轴 p，y 轴 Loss）+ 当前点辅助线 | 拖动 logit z；切换真实标签 y=1 / y=0；调节学习率；点「反向传播一步」按 z ← z − lr·(p−y) 更新并看到损失下降；重置 |
| 第 3 课 | 优化器对比实验室 | Canvas 二维椭圆损失山谷 + 三条实时轨迹与当前点呼吸光 | SGD / Momentum / Adam 同起点同步跑；调学习率；暂停 / 继续 / 单步 / 重置；图例实时损失；自动尊重 `prefers-reduced-motion` |
| 第 4 课 | CNN 卷积实验室 | 7×7 可涂画输入网格 → 动态输出特征图；当前卷积窗口高亮 + 逐格扫描 | 点/拖涂画输入；卷积核 竖边缘 / 横边缘 / 锐化 / 模糊；普通 / 补零；步幅 1 / 2；竖边缘图 / 方块图 / 清空；自动扫描 / 暂停 / 单步；点输出格子回看感受野 |
| 第 5 课 | 注意力热力图 | SVG 句子 token 弧线图 + 注意力权重条；最大权重弧线金色流动 | 点任意词作为 query；切换「因果掩码（只能看前文）」；实时显示各词权重与文字解读；支持键盘 Enter / 空格选择 |
| 第 6 课 | 训练循环模拟器 | Canvas 训练 / 验证损失曲线与图例 + 四步训练循环高亮 | 选学习率 0.001 / 0.01 / 0.1；batch 16 / 32 / 64；总 epoch 8–40；开始 / 暂停 / 单步 / 重置；实时 Epoch / 训练损失 / 验证损失 / 验证准确率 |
| 第 7 课 | 混淆矩阵与阈值 | SVG 正负样本得分分布 + 阈值线 + 2×2 混淆矩阵 + Precision / Recall / F1 | 拖动阈值 0.05–0.95；实时更新 TP / FN / FP / TN、指标和样本命中 / 漏报 / 误报点数；一键「找到最佳 F1 阈值」；重置 0.50 |

## 设计与可用性

- 沿用 v0.8.0 深墨绿夜间天文台视觉：玻璃卡片、翡翠青绿 / 暖金琥珀 / 冷灰蓝三色语义、宋体标题、大字号与低密度；
- 所有数值与图形实时响应输入，不是静态示意图；Canvas 适配 DPR（上限 2×）；
- 每节课实验位于标题与知识点标签之后、正文之前，打开课时即可上手；
- 课程详情页实验入口条可横向滚动，手机 390px 下 7 个实验全部无横向页面溢出；CNN 实验在手机端改为输入 / 输出竖向排布、放大可点网格；
- 每项实验都有文字说明与 aria-label；Canvas / SVG 同时给出旁边数据读数，避免只靠颜色传达信息；
- 教学模拟数据为确定性模型（例如优化器损失函数、训练曲线、混淆矩阵样本），用于讲清机制，不冒充真实训练指标。

## 验收结果

- 线上 `GET /api/health` → `ok: true, version: "0.9.0", schemaVersion: "1"`。
- 公网 Playwright 验收 **50 / 50 通过**：
  - 课程页 7 张实验卡片、7 个「交互实验」标注、点击第 4 张卡片直达第 4 课；
  - 神经元：拖动输入改变输出概率、切 Sigmoid 更新公式与激活状态、清零预设生效；
  - 反向传播：单步梯度下降后损失下降且 z 改变、切换 y=0 更新曲线标签、重置恢复；
  - 优化器：Canvas 挂载、自动运行步数 > 0、三项损失实时显示、暂停后步数不变、单步 +1、lr 滑块更新；
  - CNN：49 输入格 / 默认 5×5 输出 25 格、切横边缘核输出变化、stride 2 输出 3×3=9 格、补零输出 7×7=49 格、点击输入格涂画、单步扫描更新窗口状态；
  - 注意力：5 个 token、点词切换 query、因果掩码把 4 个后文 token 变暗并更新说明；
  - 训练模拟器：重置归零、开始训练后 epoch 前进且出现训练 / 验证损失与准确率、暂停后 epoch 不再变化、切学习率重置；
  - 混淆矩阵：20 个样本点、阈值 0.50 下 TP/FN/FP/TN = 9/1/1/9、阈值 0.80 更新为 TP=4/FP=0、最佳 F1 按钮达到 ≥90%；
  - 手机 390px：7 节课实验页全部零横向溢出、CNN 网格可点击；桌面 / 手机全部页面 `pageerror` 为 0。
- 切页清理：路由切换 / 重绘时调用 `disposeDeepViz()`，清理 interval、timeout、RAF、window 监听；无残留定时器报错。
- Service Worker 缓存升级 `studyflow-v0.9.0-1`，PRECACHE 新增 `/dl-viz.js`。
- 引擎单测 12 / 12；语法检查与静态部署预检通过。
- 截图（线上无注入实拍）：
  - `docs/screenshots/hub-v090-course-viz-strip-desktop.png`
  - `docs/screenshots/hub-v090-viz-neuron-desktop.png`
  - `docs/screenshots/hub-v090-viz-optimizer-desktop.png`
  - `docs/screenshots/hub-v090-viz-cnn-desktop.png`
  - `docs/screenshots/hub-v090-viz-attention-desktop.png`
  - `docs/screenshots/hub-v090-viz-training-desktop.png`
  - `docs/screenshots/hub-v090-viz-error-desktop.png`
  - `docs/screenshots/hub-v090-viz-cnn-mobile.png`

## 边界说明

- 当前 7 个可视化全部针对深度学习核心课；Python 零基础起步、用 AI 学会学习、数据分析第一课暂未加内嵌实验；
- 所有实验为概念教学用的确定性模拟，不连接真实 PyTorch 训练进程，也不能替代动手写代码；
- WebGL 相关 3D 星图回退策略保持 v0.8.0 不变；本模块不依赖 WebGL，纯 SVG / Canvas 2D。
