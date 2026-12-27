# v0.15.0 · 深度学习课程完善与配套工具箱

日期：2026-12-28　线上：https://study.badhope.top　版本：0.15.0 / schemaVersion 1

## 背景

用户提出「深度学习的课程，我觉得你可以完善一下，包括各种用到的工具」。复查发现原 7 节深度学习核心课偏概念提纲：每节 2–3 个小节、1 段代码、2 道自测，提到 PyTorch 但没有把真实会遇到的工具链（虚拟环境、torchvision、torchinfo、autograd 验算、TensorBoard、AMP、Transformers、scikit-learn、ONNX Runtime、Gradio）讲成可执行的流程，也缺少可以随手试的参数 / 显存 / 训练工具。

本轮为纯前端与课程内容升级，不新增数据库表、不新增后端接口、不改变学习进度与知识图谱结构（仍 7 节、15 知识点、18 条连线、每节 2 道自测）。

## 做了什么

### 1. 七节核心课全面加深（约 72 → 107 分钟）

- 课程正文从 16 个小节扩到 **37 个小节**，代码示例扩到 **16 段**（合计约 7,500 字符），新增 **13 条工具提示**；7 节课全部补充「本课工具」标签与「工具箱全部工具」入口。
- **第 1 课 · 从感知机到多层感知机**：新增 Python 虚拟环境 / CPU 版 PyTorch / JupyterLab 一次装好、Kaiming 初始化提示、同一个 MLP 的 NumPy 与 PyTorch 对照。
- **第 2 课 · 损失函数与反向传播**：新增 PyTorch autograd + 中心差分梯度验算、`CrossEntropyLoss` 标签形状说明、梯度累积 / 二次 backward / 梯度爆炸 / anomaly 检测常见坑。
- **第 3 课 · 优化器、学习率与正则化**：新增 AdamW + CosineAnnealingLR + `clip_grad_norm_` 代码；补「先让小数据集过拟合、再单变量调参」的稳定流程与 `ReduceLROnPlateau`。
- **第 4 课 · 卷积神经网络 CNN**：新增 torchvision 数据集 / 预处理 / DataLoader、torchinfo 每层形状与参数量核对、Flatten 维度常见错误、ResNet 残差与迁移学习路线。
- **第 5 课 · 序列建模**：新增 `nn.Embedding` + `nn.MultiheadAttention` 因果 mask 代码；新增 Hugging Face `AutoTokenizer` / `AutoModelForSequenceClassification` 微调骨架与 mask / padding / truncation 说明。
- **第 6 课 · PyTorch 训练完整流程**：给出可直接运行的 Fashion-MNIST 完整训练脚本（随机种子、DataLoader、CNN、AdamW、每轮验证、按验证准确率保存 `best.pt`）；新增 TensorBoard 标量记录、AMP / 种子 / profiler / 检查点调试清单。
- **第 7 课 · 综合实战**：新增 scikit-learn 混淆矩阵与分类报告、检查点 + ONNX 导出（`opset_version=17`）、Gradio 预处理一致性与端到端冒烟测试、上线检查与实验记录清单。
- 阅读器小改：支持代码块自定义标题（`codeLabel`）、工具提示框（`note`）、「本课工具」标签；内联加粗语法正确渲染。

### 2. 新增「深度学习工具箱」页（`#/learn/deep-learning/toolbox`）

课程页新增入口卡与「深度学习工具箱 →」按钮，每节课的「本课工具」行也可进入。

1. **MLP 二分类训练场**：浏览器内真实手写两层隐藏层 MLP 的前向、反向传播与优化器；可选双月 / 同心圆 / 异或数据集、隐藏宽度 4 / 8 / 16、ReLU / Tanh / Sigmoid、Adam / SGD+Momentum / SGD、5 档学习率；实时绘制决策边界、损失曲线、训练步数 / 损失 / 准确率；支持开始 / 暂停 / 继续 / 重置，换配置自动重置。纯本地计算，不上传任何数据。
2. **层形状与参数量计算器**：Linear、Conv2d、MultiheadAttention 三种模式实时计算输出形状、参数量、特征图元素 / 注意力矩阵大小与公式；校验 groups 整除、卷积核越界、heads 整除，并给出中文错误提示。
3. **训练显存估算器**：按参数量、优化器、FP32 / AMP、激活缓存与余量粗估推理权重、参数状态与训练总显存，拆出权重 / 梯度 / FP32 主权重（AMP）/ 优化器状态 / 激活 / 预留各项，并给出常见显存档位建议；明确标注粗估口径与「以 `torch.cuda.max_memory_allocated()` 实测为准」。
4. **常用工具速查**：10 个可折叠并一键复制的工具片段——Python 虚拟环境、PyTorch CPU/GPU 安装检查、NumPy 张量、PyTorch autograd、torchvision 数据与预训练模型、torchinfo、TensorBoard、Transformers 预训练模型（可换魔搭本地权重）、ONNX 导出与 ONNX Runtime、Gradio 交互演示。

工具箱支持亮色默认主题与夜间主题；手机 390px 下画布、表单与速查卡片均单列可读；离开页面通过 `disposeDeepToolbox()` 取消 RAF 与监听器。

### 3. 版本与缓存

- 版本统一 `0.15.0`：`integration/server`、`apps/ai-engine`（`ENGINE_VERSION` 与单测）。
- Service Worker 缓存升级 `studyflow-v0.15.0-1`，预缓存新增 `/dl-toolbox.js`。

## 验收

- 线上健康检查 `0.15.0 / schemaVersion 1`；`/sw.js` 为 v0.15.0 且预缓存 `/dl-toolbox.js`。
- Playwright 公网端到端 **82 / 82** 通过：
  - 课程数据：7 节 / 107 分钟 / 37 小节 / 16 段代码 / 13 条工具提示 / 14 道自测 / 每节 ≥3 个工具；第 1 / 6 / 7 课工具实战章节存在。
  - 课程首页、课程详情页：工具箱文案与元信息、入口按钮与入口卡、7 行课程目录、15 节点 3D 星盘回归、零横向溢出。
  - 工具箱：4 个工具卡与工具路线；MLP 初始状态、真实训练（step ≥20、有限损失下降、准确率 ≥60%、决策边界像素刷新、损失曲线绘制）、暂停 / 继续、数据集切换重置、重置；形状计算器 Linear 65,664 / Conv2d 224→110 / 4.9 K / Attention 1,050,624 / 262,144 元素 / 非法 heads 中文错误；显存估算默认 2.85 GB、SGD 2.74 GB、AMP 主权重与推理 0.05 GB、激活 10 GB 时 12.34 GB 与 16 GB 推荐、余量 0% 10.28 GB；10 张速查卡、展开 / 收起、剪贴板实际写入 TensorBoard 片段；离页后训练步数不再增长。
  - 7 节课逐一巡检：工具标签 + 工具箱链接、≥5 小节、≥1 代码块、≥1 工具提示、2 道自测、无横向溢出；第 1 课自测交互与工具箱链接、完整训练脚本、ONNX / Gradio 内容核对。
  - 默认亮色 + 暗色主题切换、手机 390px：课程页入口卡、工具箱全页、MLP 画布适配与训练、形状计算器、速查展开、课时工具提示，均零溢出、零 pageerror。
  - 登录学员回归：课程星图 15 节点、我的学习分析星图、AI 导师 3D 星盘未回归；登录态工具箱正常。
- AI 引擎单元测试 **12 / 12** 通过。
- 13 张 WebP 截图入库 `docs/screenshots/v15/`。

## 测试期间修复的问题

- 模板字符串里的反引号提前闭合导致 `/dl-toolbox.js` 浏览器解析失败（Node 语法检查未捕获，浏览器实测发现）；改成 `<code>` 标签。
- MLP 训练场 Adam 二阶矩漏写梯度平方，导致第一步更新后权重 NaN；补成 `grad * grad` 并离线验证 120 步 loss 从 0.72 降到 0.0006。
- 形状计算器 `[hidden]` 字段被 `display:grid` 覆盖导致三种模式的输入同时显示；补 `.dl-tb-wrap [hidden] { display:none !important; }`。
- 决策边界逐格半透明叠加产生网格接缝；改为不透明混色并重叠 1px，同时把网格降到 42×30。

## 边界

- 站内训练场是纯教学用的小型 MLP（全批量、2 隐藏层、2 维二分类数据、最多几百步），只用于理解决策边界 / 优化器 / 学习率，不代表真实数据集或生产模型表现，也没有接入服务端代码执行。
- 显存估算为粗估公式，不计框架开销、显存碎片与具体算子临时内存；激活缓存需按任务实测填入。
- 速查命令不锁定包版本，实际安装请以 PyTorch / torchvision / transformers / Gradio 等官方文档为准；Gradio 片段是接上前文模型与 `eval_tf` 的示例骨架。
- 未新增知识节点，图谱仍为 15 节点 / 18 边；工具箱页不计入课时进度与自测统计。