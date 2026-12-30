export const BUILTIN_COURSES = [
  {
    id: 'deep-learning',
    title: '深度学习核心课：从感知机到 Transformer',
    subtitle: '一条主线学完神经网络、反向传播、CNN、注意力与训练落地，再用工具箱补齐环境、调试与部署',
    level: '核心课程',
    tag: '深度学习',
    minutes: 107,
    featured: true,
    summary: '7 节核心课 + 15 个知识节点图谱 + 深度学习工具箱：从神经元、损失函数与反向传播，到 CNN、LSTM、注意力与 Transformer，再到 PyTorch 训练循环、误差分析与部署。每节配 3D 剧场、可动手实验、工具实战和即时自测；工具箱含 MLP 训练场、形状与参数量计算器、显存估算器和 10 件常用工具速查。',
    graph: {
      nodes: [
        { id: 'n1', name: '神经元与感知机', desc: '加权求和 + 偏置，最基础的线性分类器。', lesson: 0, row: 0 },
        { id: 'n2', name: '激活函数与 MLP', desc: '非线性让多层网络具备拟合复杂函数的能力。', lesson: 0, row: 1 },
        { id: 'n3', name: '损失函数', desc: '用 MSE / 交叉熵衡量预测和真实标签的差距。', lesson: 1, row: 0 },
        { id: 'n4', name: '反向传播', desc: '用链式法则从输出层向输入层计算梯度。', lesson: 1, row: 1 },
        { id: 'n5', name: '梯度下降与学习率', desc: '沿负梯度更新参数；学习率控制步长。', lesson: 2, row: 0 },
        { id: 'n6', name: '优化器 Momentum / Adam', desc: '动量与自适应学习率让训练更稳更快。', lesson: 2, row: 1 },
        { id: 'n7', name: '过拟合与正则化', desc: 'Dropout、权重衰减、早停与数据增强。', lesson: 2, row: 2 },
        { id: 'n8', name: '卷积与池化', desc: '局部连接和权值共享提取空间特征。', lesson: 3, row: 0 },
        { id: 'n9', name: 'CNN 架构与感受野', desc: '堆叠卷积与下采样扩大感受野，形成层级特征。', lesson: 3, row: 1 },
        { id: 'n10', name: 'RNN / LSTM 序列建模', desc: '隐藏状态传递历史信息，门控缓解梯度消失。', lesson: 4, row: 0 },
        { id: 'n11', name: '注意力与 Transformer', desc: '用 Q/K/V 注意力并行建模长距离依赖。', lesson: 4, row: 1 },
        { id: 'n12', name: 'PyTorch 训练循环', desc: '前向、损失、反向、更新与清零梯度的标准流程。', lesson: 5, row: 0 },
        { id: 'n13', name: '数据管道与评估指标', desc: 'Dataset/DataLoader、训练验证划分与准确率 / F1。', lesson: 5, row: 1 },
        { id: 'n14', name: '误差分析与调参', desc: '看混淆矩阵、坏例和偏差-方差，再决定下一步。', lesson: 6, row: 0 },
        { id: 'n15', name: '模型导出与部署', desc: '保存权重、推理优化、版本管理与线上监控。', lesson: 6, row: 1 },
      ],
      edges: [
        ['n1','n2'], ['n1','n3'], ['n3','n4'], ['n2','n4'], ['n4','n5'], ['n5','n6'], ['n6','n7'],
        ['n4','n8'], ['n8','n9'], ['n4','n10'], ['n10','n11'], ['n4','n12'], ['n12','n13'],
        ['n9','n14'], ['n11','n14'], ['n13','n14'], ['n14','n15'], ['n6','n12'],
      ],
    },
    lessons: [
      {
        title: '从感知机到多层感知机',
        minutes: 14,
        intro: '深度学习的最小积木是神经元：对输入做加权求和，再经过一个激活函数。把很多神经元叠成一层、再叠很多层，就有了多层感知机（MLP）。这一课先用 NumPy 看清每一步，再用 PyTorch 写出同一个网络。',
        tools: ['Python 虚拟环境', 'NumPy', 'PyTorch', 'JupyterLab'],
        sections: [
          { heading: '神经元在算什么', paragraphs: ['一个神经元接收输入向量 x，计算 `z = w·x + b`，再通过激活函数得到输出 `a = f(z)`。其中 w 是权重，b 是偏置；点积表示每个输入按重要程度加权，偏置控制神经元整体有多容易被激活。', '单个神经元本质上是一个线性分类器；它能画出一条直线（或超平面）把两类样本分开，但解决不了异或（XOR）这类非线性问题。'] },
          { heading: '激活函数带来非线性', bullets: ['**Sigmoid**：把输出压到 (0, 1)，适合概率输出，但在两端容易梯度消失。', '**Tanh**：输出 (-1, 1)，均值为 0，比 Sigmoid 更利于优化。', '**ReLU**：$\\max(0, x)$，计算简单、缓解梯度消失，是隐藏层最常用的默认选择；注意「死亡 ReLU」可用 LeakyReLU 缓解。'], paragraphs: ['如果没有激活函数，多层线性变换叠加仍然是线性变换，堆再多层也没有意义。'] },
          { heading: '从一层到多层：前向传播', paragraphs: ['一层的输出作为下一层的输入，直到得到最终预测：$h_1 = \\mathrm{ReLU}(W_1 x + b_1)$，$h_2 = \\mathrm{ReLU}(W_2 h_1 + b_2)$，$\\hat{y} = \\mathrm{softmax}(W_3 h_2 + b_3)$。输入层维度由特征决定，输出层维度由任务决定：二分类常用 1 个 Sigmoid 输出，多分类用 $K$ 个 Logits + Softmax。'], code: `import numpy as np

def relu(z):
    return np.maximum(0, z)

# 两层 MLP：输入 3 维 → 隐藏层 4 维 → 输出 2 类
rng = np.random.default_rng(0)
W1 = rng.normal(0, 0.5, (3, 4)); b1 = np.zeros(4)
W2 = rng.normal(0, 0.5, (4, 2)); b2 = np.zeros(2)

x = np.array([1.0, -2.0, 0.5])
h = relu(x @ W1 + b1)
logits = h @ W2 + b2
probs = np.exp(logits) / np.exp(logits).sum()
print(probs)`, codeLabel: 'NumPy · 两层 MLP 前向传播' },
          { heading: '工具起步：Python、NumPy 与 PyTorch', paragraphs: ['后面每一课都会用到同一套工具：Python 写脚本，NumPy 理解张量形状与向量化，PyTorch 负责自动微分、神经网络层与 GPU 加速。第一次学习不需要装 CUDA 版 PyTorch，CPU 版足以跑通前几课的小例子。'], bullets: ['用 `python -m venv .venv` 给每个项目建独立虚拟环境，避免包版本互相污染；Windows 与 macOS / Linux 的激活命令不同。', '`NumPy` 是数组与线性代数基础；`PyTorch` 张量用法与 NumPy 很像，但多了自动微分、GPU 与 `nn` 模块。', '交互式探索用 `JupyterLab`；本地暂时不想装环境，可以用百度 AI Studio 或魔搭社区的在线 Notebook 先跑通。'], code: `# 终端：创建并激活虚拟环境，安装 CPU 版 PyTorch 与常用工具
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\\Scripts\\activate
pip install numpy jupyterlab
pip install torch torchvision --index-url https://download.pytorch.org/whl/cpu`, codeLabel: '终端命令 · 一次性准备环境', note: '装好后运行 `python -c "import torch; print(torch.__version__)"` 验证。GPU 版本不要照抄上面的 CPU 命令，按 PyTorch 官网选择器安装与本机显卡驱动匹配的版本。' },
          { heading: '同一个 MLP 用 PyTorch 写', paragraphs: ['对照上面的 NumPy 版本，PyTorch 把参数和计算都装进张量里；`nn.Sequential` 负责搭网络，`forward` 不再手动写矩阵乘法。注意 PyTorch 线性层的输入形状是最后一维，前面可以带 batch 维。'], code: `import torch
import torch.nn as nn

model = nn.Sequential(
    nn.Linear(3, 4),
    nn.ReLU(),
    nn.Linear(4, 2),
)
x = torch.tensor([[1.0, -2.0, 0.5]])
logits = model(x)                 # shape: [1, 2]
probs = torch.softmax(logits, dim=1)
print(probs)`, codeLabel: 'PyTorch · 同一个 MLP', note: '权重初始化常用 Kaiming 初始化（`nn.init.kaiming_normal_`）配合 ReLU；全零初始化会让同一层神经元学得一模一样，训练很难起步。' },
        ],
        keyPoints: ['神经元 = 线性加权 + 偏置 + 激活函数；激活函数提供非线性，多分类输出用 Softmax 转概率分布。', 'NumPy 帮你看清张量形状与矩阵运算，PyTorch 负责自动微分、模型层与设备调度。', '先用虚拟环境装 CPU 版跑通，再按需换 GPU 版本；不要在系统 Python 里直接堆包。'],
        knowledgePoints: ['n1', 'n2'],
        quiz: [
          { q: '为什么深度学习模型需要激活函数？', options: ['为了让参数变多', '为了引入非线性表达能力', '为了加快显存读取'], answer: 1, optionFeedback: ["参数变多并不是激活函数的目的，多层线性变换叠加仍然等价于一层线性变换。", "", "激活函数不会加快显存读取，它解决的是网络表达能力问题。"], hints: ['先想：如果每一层都只是矩阵乘法，多层叠起来会变成什么？', '线性变换复合还是线性变换，激活函数的作用是打破这一点。'], explain: '没有非线性，层层线性变换叠加仍是线性变换。' },
          { q: '隐藏层最常用的默认激活函数通常是？', options: ['Sigmoid', 'ReLU', 'Softmax'], answer: 1, optionFeedback: ["Sigmoid 把输出压到 (0, 1)，两端容易梯度消失，通常不作为隐藏层默认选择。", "", "Softmax 通常只放在多分类输出层把 logits 变成概率分布，不用于隐藏层默认激活。"], hints: ['看看哪个函数计算最简单，又不容易让梯度消失？', '它在负数区域输出 0，正数区域保持不变。'], explain: 'ReLU 计算简单且缓解梯度消失；Softmax 通常只放在多分类输出层。' },
        ],
      },
      {
        title: '损失函数与反向传播',
        minutes: 15,
        intro: '神经网络怎么知道自己错在哪？先用损失函数量化误差，再用反向传播把误差的「责任」分配给每个参数，得到梯度。这一课会用 NumPy 手算一次，再用 PyTorch autograd 验算。',
        tools: ['NumPy', 'PyTorch autograd', '梯度裁剪'],
        sections: [
          { heading: '任务决定损失函数', bullets: ['回归任务：均方误差 $\\mathrm{MSE} = \\frac{1}{N}\\sum_{i=1}^{N}(\\hat{y}_i - y_i)^2$。', '二分类：二元交叉熵 $\\mathrm{BCE} = -\\frac{1}{N}\\sum_{i=1}^{N}\\left[y_i\\log p_i + (1-y_i)\\log(1-p_i)\\right]$，配合 Sigmoid 输出。', '多分类：交叉熵损失 $\\mathrm{CrossEntropy} = -\\log p_{\\text{true}}$，配合 Softmax 输出。'], paragraphs: ['交叉熵对大错特错更敏感：真实类别的预测概率越接近 0，损失越大。PyTorch 的 `CrossEntropyLoss` 接收 `[B, C]` 的 logits 和 `[B]` 的类别下标，内部已经包含 LogSoftmax，不要再手动加一次 Softmax。'] },
          { heading: '反向传播就是链式法则', paragraphs: ['假设 $L = f(g(x))$，那么 $\\frac{\\partial L}{\\partial x} = \\frac{\\partial f}{\\partial g}\\cdot\\frac{\\partial g}{\\partial x}$。对一整张计算图，从输出往输入逐层应用链式法则，把上游梯度乘上局部导数即可。', '在 MLP 中：$dW_2 = h^\\top\\,d\\mathrm{logits}$，$dh = d\\mathrm{logits}\\,W_2^\\top$，$dz_1 = dh \\odot \\mathbb{1}[z_1 > 0]$，$dW_1 = x^\\top dz_1$。实际框架用自动微分完成，但理解这条链能帮你排查梯度为 0 或爆炸。'] },
          { heading: '用 NumPy 看一次梯度', paragraphs: ['把 softmax 交叉熵对 logits 的梯度写成 $p - \\mathrm{onehot}(y)$，再看一层线性层如何更新权重。'], code: `import numpy as np

def softmax(z):
    z = z - z.max(axis=1, keepdims=True)
    e = np.exp(z)
    return e / e.sum(axis=1, keepdims=True)

X = np.array([[1.0, 0.0], [0.0, 1.0]])
y = np.array([0, 1])
W = np.array([[0.2, -0.1], [0.3, 0.4]])
P = softmax(X @ W)
loss = -np.log(P[np.arange(2), y]).mean()
dlogits = (P - np.eye(2)[y]) / 2
dW = X.T @ dlogits
print("loss", loss, "\\ndW", dW)`, codeLabel: 'NumPy · softmax 交叉熵梯度' },
          { heading: '工具实战：让 PyTorch autograd 验算梯度', paragraphs: ['手写反向传播是为了理解链式法则；真正训练时用 PyTorch 的 `autograd`：只要张量 `requires_grad=True`，对损失调用 `.backward()`，梯度就会累积到 `.grad`。可用中心差分手动验算一次，确认自己对梯度的直觉没错。'], code: `import torch

w = torch.tensor([1.5, -0.7], requires_grad=True)
x = torch.tensor([0.4, 2.0])
y = torch.tensor(1.0)
loss = (x @ w - y).pow(2)
loss.backward()
print(w.grad)          # 2 * (x·w - y) * x

# 数值梯度检查（中心差分）
eps = 1e-5
with torch.no_grad():
    w1 = w + torch.tensor([eps, 0.0]); w2 = w - torch.tensor([eps, 0.0])
    num0 = ((x @ w1 - y) ** 2 - (x @ w2 - y) ** 2) / (2 * eps)
print(num0, w.grad[0])`, codeLabel: 'PyTorch · autograd 与数值梯度', note: '`loss.backward()` 只能在标量损失上调用，否则会报 “grad can be implicitly created only for scalar outputs”；如果模型输出是向量，先 `.sum()` 或 `.mean()`。' },
          { heading: '常见坑：梯度为 0、爆炸与累积', bullets: ['PyTorch 默认累积梯度，每轮更新前调用 `optimizer.zero_grad()`；用 `set_to_none=True` 更省内存。', '对损失调用 `.backward()` 前不要套 `torch.no_grad()`；同一个计算图第二次 backward 会报错，必要时用 `retain_graph=True`，但更该检查代码结构。', '梯度范数突然变大时，用 `torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)` 裁剪。', '排查 NaN / inf 可临时打开 `torch.autograd.set_detect_anomaly(True)`：它很慢，但能指出具体是哪个算子出错。'], paragraphs: ['显存不足时的常见错误之一是「忘记 `torch.no_grad()` 做评估」；另外，`CrossEntropyLoss` 的标签必须是 `long` 类型类别下标，传 one-hot 或 float 标签往往直接报错。'] },
        ],
        keyPoints: ['回归用 MSE，二分类用 BCE，多分类用交叉熵；PyTorch 的 `CrossEntropyLoss` 接收 logits 与类别下标。', '反向传播 = 沿计算图从输出到输入逐层应用链式法则；softmax + 交叉熵的梯度形式为 $p - y_{\\text{onehot}}$。', '用 `requires_grad`、`.backward()` 与 `.grad` 自动求梯度；记得清零梯度、必要时裁剪，并用中心差分验算。'],
        knowledgePoints: ['n3', 'n4'],
        quiz: [
          { q: '多分类任务最常用的损失函数是？', options: ['MSE', '二元交叉熵', '交叉熵', 'Hinge 损失'], answer: 2, optionFeedback: ["MSE 常用于回归任务；多分类需要配合概率输出使用交叉熵。", "二元交叉熵用于二分类（通常是 1 个 Sigmoid 输出），不是多分类首选。", "", "Hinge 损失常用于支持向量机类间隔分类，不是多分类深度学习默认损失。"], hints: ['输出层用 Softmax 把 K 个 logits 变成概率分布，该配哪个损失？', '它只关心真实类别预测概率的负对数。'], explain: '多分类通常使用 Softmax + 交叉熵；PyTorch 的 CrossEntropyLoss 已融合两者。' },
          { q: '反向传播的核心数学工具是？', options: ['链式法则', '傅里叶变换', '矩阵求逆'], answer: 0, optionFeedback: ["", "傅里叶变换用于频域分析，和反向传播的链式求导无关。", "矩阵求逆代价高且不可微，反向传播靠链式法则而不是求逆。"], hints: ['要把输出误差的责任逐层分给每个参数，需要用什么法则？', '复合函数求导的链式法则。'], explain: '反向传播用链式法则沿计算图逐层计算梯度。' },
        ],
      },
      {
        title: '优化器、学习率与正则化',
        minutes: 14,
        intro: '有了梯度，下一步是怎么更新参数、走多快、怎么避免把训练集「背下来」。这一课把 SGD、Momentum、AdamW、学习率调度和正则化串起来，并给出 PyTorch 里的标准写法。',
        tools: ['PyTorch optim', 'CosineAnnealingLR', 'grad clip'],
        sections: [
          { heading: '梯度下降与学习率', paragraphs: ['最基础的更新是 $w \\leftarrow w - \\eta \\nabla L(w)$（$\\eta$ 为学习率）。学习率太大容易震荡甚至发散，太小则收敛很慢。实践先用 `1e-3`（AdamW）或 `1e-2`（SGD）试起，配合学习率预热与余弦衰减。', '小批量随机梯度下降（Mini-batch SGD）每次用一小批数据估计梯度，兼顾速度和噪声；batch size 太小时梯度噪声大，太大则显存和泛化可能不同。'] },
          { heading: '从 SGD 到 Adam', bullets: ['**SGD + Momentum**：累积历史梯度方向，减少震荡、加速穿过平坦区域。', '**RMSProp / Adam**：为每个参数自适应调整学习率；Adam = Momentum + 二阶矩估计，是通用默认首选。', '**AdamW**：把权重衰减与梯度更新解耦，Transformer 等模型常优先使用。'], paragraphs: ['优化器不是越复杂越好：CV 小任务上 SGD + Momentum 往往泛化好，序列 / Transformer 任务多用 AdamW。', 'Adam 的一阶 / 二阶矩估计与参数更新：$$m_t = \\beta_1 m_{t-1} + (1-\\beta_1)g_t,\\quad v_t = \\beta_2 v_{t-1} + (1-\\beta_2)g_t^2$$ $$\\theta_t = \\theta_{t-1} - \\eta\\frac{\\hat{m}_t}{\\sqrt{\\hat{v}_t}+\\epsilon}$$'] },
          { heading: '过拟合：训练很好，验证变差', bullets: ['**L2 权重衰减**：在损失中加 $\\lambda\\lVert w\\rVert_2^2$，限制权重过大；AdamW 把衰减从梯度中解耦。', '**Dropout**：训练时随机丢弃一部分神经元，减少共适应；评估前记得 `model.eval()`。', '**数据增强**：图像翻转 / 裁剪 / 颜色扰动，文本同义替换或回译；只加在训练集上。', '**早停**：验证集指标变差时停止训练并保留最佳权重。'], paragraphs: ['把数据分成训练 / 验证 / 测试三份：训练集更新参数，验证集选超参数和早停，测试集只在最后评估一次。'] },
          { heading: '工具实战：优化器、调度器与梯度裁剪', paragraphs: ['PyTorch 把优化器和学习率调度器拆成两个对象：优化器持有参数与动量状态，调度器只负责调整优化器里的学习率。常见顺序是每个 epoch 更新完参数后调用 `scheduler.step()`；按 batch 更新的调度器用法不同，先看对应文档。'], code: `import torch

optimizer = torch.optim.AdamW(model.parameters(), lr=3e-4, weight_decay=0.01)
scheduler = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, T_max=30)

for epoch in range(30):
    for xb, yb in train_loader:
        optimizer.zero_grad(set_to_none=True)
        loss = loss_fn(model(xb), yb)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
    scheduler.step()
    print(epoch, optimizer.param_groups[0]["lr"])`, codeLabel: 'PyTorch · AdamW + 余弦退火 + 梯度裁剪', note: '`weight_decay=0.01` 在 AdamW 中直接作用于参数更新；旧式 `Adam(weight_decay=...)` 会把衰减混进梯度里，效果不同，新项目优先用 AdamW。' },
          { heading: '怎么调：一个小而稳的流程', bullets: ['先固定一个小数据集（例如 500 张图）把训练跑通，确认模型能过拟合到 95% 以上，再上全量数据。', '让学习率在 `1e-4`–`3e-3`（AdamW）之间做小范围对比；每次只改一个因素。', '同时看训练损失与验证损失：训练损失不降是欠拟合或学习率太小；验证损失回升是过拟合信号。', '用 `ReduceLROnPlateau(optimizer, mode="min", patience=3, factor=0.5)` 做简单降学习率，比一开始堆复杂调度更稳。'] },
        ],
        keyPoints: ['学习率是训练最重要的超参数之一，先大后小的调度通常有效；先用小数据集确认模型能过拟合。', 'AdamW 是通用默认优化器，SGD + Momentum 仍是 CV 基线常用选择；权重衰减优先用 AdamW 的解耦实现。', '正则化与验证集早停用于对抗过拟合；调度器与梯度裁剪是稳定训练的两件基础工具。'],
        knowledgePoints: ['n5', 'n6', 'n7'],
        quiz: [
          { q: '训练损失持续下降但验证损失开始上升，最可能发生了什么？', options: ['欠拟合', '过拟合', '梯度消失'], answer: 1, optionFeedback: ["欠拟合是训练集和验证集都差；这里训练损失还在下降，是训练好、验证变差。", "", "梯度消失通常表现为训练损失也降不下去，而不是训练好、验证差。"], hints: ['训练集越来越好、验证集却变差，模型是在记住训练样本还是学到通用规律？', '这是过拟合的典型信号，可以想早停、正则或加数据。'], explain: '训练好、验证差是过拟合的典型信号，应加正则化或早停。' },
          { q: 'Adam 优化器相比朴素 SGD 的主要优势是？', options: ['不需要反向传播', '结合动量与自适应学习率', '自动增加数据量'], answer: 1, optionFeedback: ["Adam 仍然需要反向传播得到梯度，只是更新参数的方式不同。", "", "优化器不会生成训练数据，数据量由数据集与数据增强决定。"], hints: ['Adam 这个名字来自自适应矩估计，它同时关注哪两类信息？', '它结合动量（一阶矩）和梯度平方的指数移动平均（二阶矩）来自适应调学习率。'], explain: 'Adam 使用一阶和二阶矩估计，为不同参数自适应调整步长。' },
        ],
      },
      {
        title: '卷积神经网络 CNN',
        minutes: 15,
        intro: '图像有很强的空间结构：相邻像素相关、同一特征出现在不同位置仍是同一特征。卷积神经网络用局部连接与权值共享高效地提取这些特征；这一课也会用 torchvision 和 torchinfo 把数据管线与形状核对跑通。',
        tools: ['PyTorch nn', 'torchvision', 'torchinfo'],
        sections: [
          { heading: '卷积核在做什么', paragraphs: ['一个 `3×3` 卷积核在图像上滑动，每次对窗口内像素加权求和，得到一张特征图。卷积核学到的可能是边缘、角点、纹理等模式。', '关键超参数：`kernel_size`（核大小）、`stride`（步幅）、`padding`（边缘补零）、`groups`（分组卷积）。输出尺寸公式：$H_{\\text{out}} = \\left\\lfloor\\frac{H + 2P - K}{S}\\right\\rfloor + 1$。'] },
          { heading: '池化与层级特征', paragraphs: ['最大池化（MaxPool）在每个窗口取最大值，降低分辨率、扩大后续卷积核的感受野，并带来一定平移不变性。多层堆叠后，浅层看边缘，中层看纹理和部件，深层看语义对象。', '1×1 卷积用于改变通道数、融合跨通道信息，计算量小，常见于 Inception、ResNet 的瓶颈结构。'] },
          { heading: '一个最小 CNN 定义', paragraphs: ['下面用 PyTorch 定义一个处理 1×28×28 灰度图（如 Fashion-MNIST）的小型 CNN。卷积后接 ReLU 和池化，最后用全连接层输出 10 类 logits。'], code: `import torch
import torch.nn as nn

model = nn.Sequential(
    nn.Conv2d(1, 16, kernel_size=3, padding=1),  # [B,16,28,28]
    nn.ReLU(),
    nn.MaxPool2d(2),                              # [B,16,14,14]
    nn.Conv2d(16, 32, kernel_size=3, padding=1),  # [B,32,14,14]
    nn.ReLU(),
    nn.MaxPool2d(2),                              # [B,32,7,7]
    nn.Flatten(),
    nn.Linear(32 * 7 * 7, 10),
)
print(model)`, codeLabel: 'PyTorch · 小型 CNN' },
          { heading: '工具实战：torchvision 数据管线与形状核对', paragraphs: ['自己写 Dataset 之前，先看 torchvision 是否已有现成数据集与预处理。`ToTensor()` 会把 PIL 图像转成 `[C,H,W]` 的 float32 并缩放到 `[0,1]`；`DataLoader` 再帮我们拼成 `[B,C,H,W]` 的 batch。'], code: `from torchvision import datasets, transforms
from torch.utils.data import DataLoader

tf = transforms.Compose([
    transforms.RandomHorizontalFlip(),
    transforms.ToTensor(),
    transforms.Normalize((0.2860,), (0.3530,)),   # Fashion-MNIST 的均值 / 标准差
])
train_ds = datasets.FashionMNIST("data", train=True, download=True, transform=tf)
train_loader = DataLoader(train_ds, batch_size=64, shuffle=True, num_workers=2)

xb, yb = next(iter(train_loader))
print(xb.shape, yb.shape)       # torch.Size([64, 1, 28, 28]) torch.Size([64])`, codeLabel: 'torchvision · 数据集与 DataLoader', note: '`pip install torchvision` 已包含在 PyTorch 安装命令里。下载数据集慢时可换网络或先用小样本跑通；Windows 脚本里 `num_workers` 先用 0，或把入口放进 `if __name__ == "__main__":` 避免多进程报错。' },
          { heading: '工具实战：用 torchinfo 核对每层形状与参数', paragraphs: ['CNN 最常见的问题是 Flatten 之后的维度算错。用 `torchinfo.summary` 可以把每一层的输出形状与参数量一次打印出来，比在 `forward` 里到处 `print(x.shape)` 更快。'], code: `# 终端：pip install torchinfo
from torchinfo import summary

summary(
    model,
    input_size=(1, 1, 28, 28),
    col_names=("output_shape", "num_params"),
)`, codeLabel: 'torchinfo · 网络摘要', note: '`nn.Linear(32 * 7 * 7, 10)` 里的 32 来自上一层的输出通道，7×7 来自两次池化后的空间尺寸；改输入分辨率或池化次数后，这个数字也要跟着改。也可以打开课程工具箱里的「层形状与参数量计算器」先手算一遍。' },
          { heading: '从 CNN 到 ResNet：迁移学习', bullets: ['VGG 证明「更深的卷积堆叠」有效，ResNet 用残差连接 $y = F(x) + x$ 让上百层网络也能稳定训练。', '小数据集任务先用 `torchvision.models` 的预训练权重，只替换最后的全连接层做微调；冻结前面的特征层可以省显存、加快收敛。', '卷积核被共享到整张图，所以参数量与输入分辨率无关；但 BatchNorm / 全局池化后的特征仍会随输入尺寸变化。', '经典架构可以按任务挑：LeNet 适合入门，ResNet 适合通用视觉主干，MobileNet 适合端侧部署。'] },
        ],
        keyPoints: ['卷积通过局部连接和权值共享减少参数，适合处理图像等网格数据。', '输出形状用 $\\left\\lfloor(H + 2P - K) / S\\right\\rfloor + 1$ 核对，池化降低分辨率并扩大感受野；$1\\times1$ 卷积用于通道融合和降维。', '工具流：torchvision 管数据与预训练模型，torchinfo 核对每层形状，迁移学习让小数据任务也能起步。'],
        knowledgePoints: ['n8', 'n9'],
        quiz: [
          { q: 'CNN 相比全连接 MLP 处理图像的主要优势是？', options: ['参数一定更少且不需要反向传播', '利用局部相关性与权值共享', '可以自动生成训练数据'], answer: 1, optionFeedback: ["CNN 仍需要反向传播；参数更少来自局部连接和权值共享，不是必然更少且无需训练。", "", "CNN 不会生成训练数据，它的优势来自结构先验（局部连接、权值共享）。"], hints: ['图像里相邻像素关系很近，同一个图案出现在不同位置该怎么处理？', '局部连接 + 权值共享，既减少参数又保留空间结构。'], explain: '卷积核在空间上共享权重，参数更少、归纳偏置更适合图像。' },
          { q: '最大池化层的主要作用是？', options: ['增加通道数', '降低空间分辨率并扩大感受野', '把标签转成 one-hot'], answer: 1, optionFeedback: ["池化只改变空间尺寸，不负责增加通道数；通道数由卷积核数量决定。", "", "把标签转 one-hot 是损失函数/数据预处理的事，与池化无关。"], hints: ['池化不学习参数，它在每个小窗口里做什么运算？', '取窗口内最大值，降低分辨率并保留最显著响应。'], explain: '池化保留最显著响应，同时缩小特征图尺寸。' },
        ],
      },
      {
        title: '序列建模：RNN、LSTM 与注意力',
        minutes: 15,
        intro: '文本、语音、时间序列都有先后顺序。RNN 用隐藏状态记住历史，LSTM 用门控缓解长程遗忘，而注意力机制让模型直接关注最相关的部分。这一课会用 PyTorch 的 Embedding、MultiheadAttention 和预训练 Transformers 把形状与 mask 跑通。',
        tools: ['PyTorch nn', 'nn.MultiheadAttention', 'Transformers'],
        sections: [
          { heading: 'RNN 与 LSTM', paragraphs: ['RNN 在每个时间步读取 $x_t$ 和上一步隐藏状态 $h_{t-1}$，更新 $h_t = f(W_h h_{t-1} + W_x x_t + b)$。但长序列中梯度连乘容易消失或爆炸。', 'LSTM 引入输入门、遗忘门、输出门与细胞状态 $c_t$，让信息可以更稳定地沿时间传递。GRU 是更轻量的变体。'] },
          { heading: '注意力机制：按需读取', paragraphs: ['在 Seq2Seq 中，解码每一步对编码器所有位置计算相关性权重：$e_i = q\\cdot k_i$，$\\alpha_i = \\mathrm{softmax}_i(e_i)$，$\\mathrm{context} = \\sum_i \\alpha_i v_i$。模型不再把所有历史压进一个固定向量。', '自注意力（Self-Attention）用同一序列生成 Q、K、V：$$\\mathrm{Attention}(Q, K, V) = \\mathrm{softmax}\\!\\left(\\frac{QK^\\top}{\\sqrt{d_k}}\\right)V$$ 除以 $\\sqrt{d_k}$ 是为了防止点积随维度变大后 softmax 过分尖锐；多头注意力并行学习不同的关系子空间。'] },
          { heading: 'Transformer 为什么强大', bullets: ['并行计算：序列位置之间可以同时计算注意力。', '长距离依赖：任意两个位置之间只需一层注意力即可交互。', '位置编码：因为自注意力本身不感知顺序，需要注入位置信息。', '堆叠结构：每层 = 多头注意力 + 前馈网络 + 残差连接 + LayerNorm。', 'Mask：padding mask 屏蔽补齐位置，causal mask 让第 t 个位置只能看到前 t 个 token。'], paragraphs: ['实际做文本分类 / 序列标注时，可以从预训练 Transformer（BERT、RoBERTa 等）微调开始，通常比从零训练小模型更省数据。'] },
          { heading: '工具实战：Embedding + 多头注意力', paragraphs: ['PyTorch 已内置 `nn.Embedding` 与 `nn.MultiheadAttention`。下面创建一个 `[B, T, D]` 的序列表示并做一次带因果掩码的自注意力；`batch_first=True` 表示第一维是 batch，别和 `[T, B, D]` 搞混。'], code: `import torch
import torch.nn as nn

B, T, D, H = 2, 6, 64, 4
embedding = nn.Embedding(num_embeddings=500, embedding_dim=D)
attn = nn.MultiheadAttention(embed_dim=D, num_heads=H, batch_first=True)

tokens = torch.randint(0, 500, (B, T))       # [2, 6]
x = embedding(tokens)                        # [2, 6, 64]
causal = torch.triu(torch.ones(T, T, dtype=torch.bool), diagonal=1)
out, weights = attn(x, x, x, attn_mask=causal)  # out: [2, 6, 64]
print(out.shape, weights.shape)              # weights: [2, 6, 6]`, codeLabel: 'PyTorch · Embedding 与自注意力', note: '`nn.TransformerEncoderLayer` 把多头注意力、前馈层、残差连接与 LayerNorm 封装成一层；写自己的 Transformer 前，先用它跑通形状与 mask 逻辑。' },
          { heading: '工具实战：用预训练 Transformer 做文本分类', paragraphs: ['真实任务很少从随机初始化的 Transformer 开始。`transformers` 库可以用几行代码加载分词器与预训练模型，再把 `input_ids`、`attention_mask` 送进模型。下面的分类头是随机初始化的，需要用你的数据微调。'], code: `# 终端：pip install transformers
from transformers import AutoTokenizer, AutoModelForSequenceClassification

ckpt = "bert-base-chinese"   # 也可从魔搭社区下载权重后填本地目录
tok = AutoTokenizer.from_pretrained(ckpt)
model = AutoModelForSequenceClassification.from_pretrained(ckpt, num_labels=2)

batch = tok(["今晚的课讲得很清楚", "这部分我还是没听懂"],
            padding=True, truncation=True, return_tensors="pt")
out = model(**batch)
print(out.logits.shape)      # [2, 2]`, codeLabel: 'transformers · 预训练模型推理骨架', note: '分词器负责把文本变成 token id 并给出 `attention_mask`；`padding=True` 补到 batch 内最长序列，`truncation=True` 截断超过模型上限的文本。微调时把标签放到 `batch["labels"]` 再传给模型即可计算交叉熵损失。' },
        ],
        keyPoints: ['RNN 逐步传递隐藏状态，LSTM 用门控和细胞状态保留长期信息，GRU 是更轻量的变体。', '注意力通过 Q/K/V 加权聚合信息，自注意力让序列内任意位置直接交互；mask 决定哪些位置不可见。', 'Transformer 依赖位置编码区分顺序，并用残差与 LayerNorm 稳定深层训练；实战优先从预训练模型微调。'],
        knowledgePoints: ['n10', 'n11'],
        quiz: [
          { q: 'LSTM 相比普通 RNN 最关键的改进是？', options: ['不再需要输入序列', '用门控和细胞状态缓解长程遗忘', '只能用卷积计算'], answer: 1, optionFeedback: ["LSTM 仍然逐个读取输入序列，只是增加了门控与细胞状态。", "", "LSTM 是循环结构，用门控更新细胞状态，不是卷积计算。"], hints: ['普通 RNN 的隐藏状态一路连乘，长序列容易发生什么？', '靠输入门、遗忘门、输出门和细胞状态来保留或丢弃信息。'], explain: '遗忘门 / 输入门 / 输出门共同控制信息流，缓解梯度消失。' },
          { q: 'Transformer 中需要位置编码的原因是？', options: ['自注意力本身不包含顺序信息', '为了减少显存', '为了让损失变为 0'], answer: 0, optionFeedback: ["", "位置编码不减少显存，它解决的是自注意力的置换不变性问题。", "位置编码不会让损失变成 0，它只是把 token 的位置信息注入表示。"], hints: ['自注意力对输入做的是加权求和，它天生知道词的先后顺序吗？', '注意力对排列不敏感，需要额外注入位置信息。'], explain: '自注意力对输入排列是置换不变的，需要位置编码注入顺序。' },
        ],
      },
      {
        title: 'PyTorch 训练完整流程',
        minutes: 18,
        intro: '把前面的零件装成可运行的训练脚本：数据加载、模型、损失、优化器、训练循环、验证与检查点。这一课给出完整的 Fashion-MNIST 训练骨架，并补上 TensorBoard、AMP 与性能剖析这些真正会用到的工具。',
        tools: ['PyTorch DataLoader', 'TensorBoard', 'AMP', 'torch.profiler'],
        sections: [
          { heading: '五个标准部件', bullets: ['`Dataset` + `DataLoader`：负责样本读取、打乱、分批与并行加载。', '`nn.Module`：定义网络结构，`forward` 描述前向计算。', '损失函数 `criterion`：如 `nn.CrossEntropyLoss()`。', '优化器 `optimizer`：如 `torch.optim.AdamW(model.parameters(), lr=1e-3)`。', '训练设备 `device`：CPU / CUDA / MPS，数据和模型必须在同一设备。'] },
          { heading: '一个最小但完整的训练脚本', paragraphs: ['下面这段代码可以直接保存为 `train_fashion.py` 运行。它包含随机种子、训练 / 验证 DataLoader、一个小 CNN、AdamW、每轮验证，并按验证准确率保存最佳权重。第一次建议把 `num_workers` 设为 0 先跑通；Windows 上请把训练主体放进 `if __name__ == "__main__":`。'], code: `import random
import torch
import torch.nn as nn
from torch.utils.data import DataLoader
from torchvision import datasets, transforms

def set_seed(seed=42):
    random.seed(seed); torch.manual_seed(seed)
    torch.cuda.manual_seed_all(seed)

set_seed()
device = "cuda" if torch.cuda.is_available() else "cpu"
tf = transforms.Compose([transforms.ToTensor(), transforms.Normalize((0.2860,), (0.3530,))])
train_ds = datasets.FashionMNIST("data", train=True, download=True, transform=tf)
val_ds = datasets.FashionMNIST("data", train=False, download=True, transform=tf)
train_loader = DataLoader(train_ds, batch_size=128, shuffle=True, num_workers=2, pin_memory=True)
val_loader = DataLoader(val_ds, batch_size=256, num_workers=2)

model = nn.Sequential(
    nn.Conv2d(1, 32, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
    nn.Conv2d(32, 64, 3, padding=1), nn.ReLU(), nn.MaxPool2d(2),
    nn.Flatten(), nn.Linear(64 * 7 * 7, 128), nn.ReLU(),
    nn.Dropout(0.2), nn.Linear(128, 10),
).to(device)
loss_fn = nn.CrossEntropyLoss()
opt = torch.optim.AdamW(model.parameters(), lr=1e-3, weight_decay=1e-2)

def evaluate():
    model.eval(); correct = total = 0
    with torch.no_grad():
        for xb, yb in val_loader:
            xb, yb = xb.to(device), yb.to(device)
            pred = model(xb).argmax(dim=1)
            correct += (pred == yb).sum().item(); total += len(yb)
    return correct / total

best = 0.0
for epoch in range(5):
    model.train(); running = 0.0
    for xb, yb in train_loader:
        xb, yb = xb.to(device), yb.to(device)
        opt.zero_grad(set_to_none=True)
        loss = loss_fn(model(xb), yb)
        loss.backward(); opt.step()
        running += loss.item() * len(xb)
    val_acc = evaluate()
    print(f"epoch {epoch+1}: train_loss={running/len(train_ds):.4f} val_acc={val_acc:.4f}")
    if val_acc > best:
        best = val_acc
        torch.save({"model": model.state_dict(), "val_acc": val_acc}, "best.pt")
print("best val_acc:", best)`, codeLabel: '完整训练骨架 · Fashion-MNIST + 验证 + 最佳检查点', note: '训练循环的四步顺序：zero_grad → forward → loss → backward → step。评估时用 `model.eval()` 加 `torch.no_grad()`，避免 Dropout / BatchNorm 的训练行为与不必要的计算图。' },
          { heading: '评估阶段别写错：model.eval() + no_grad', bullets: ['`model.train()` 与 `model.eval()` 会切换 Dropout、BatchNorm 等层的行为；每轮验证前切 eval，回到训练前切回 train。', '`torch.no_grad()` 关闭计算图，推理和验证时省显存；不要在这里调用 `loss.backward()`。', '按验证集指标保存最佳检查点，而不是最后一个 epoch；测试集只在最终报告时用一次。', '分类任务结合实际需求看每类召回率 / F1；类别不平衡时不要只盯准确率。'] },
          { heading: '工具实战：TensorBoard 看曲线与样本', paragraphs: ['训练循环里打印数字只适合临时调试。TensorBoard 把损失、准确率、样本图像写到 `runs/` 目录，在浏览器里查看，比较不同实验只需切换目录。'], code: `# 终端：pip install tensorboard
from torch.utils.tensorboard import SummaryWriter

writer = SummaryWriter("runs/fashion_cnn")
for epoch in range(epochs):
    # ...训练与验证...
    writer.add_scalar("loss/train", train_loss, epoch)
    writer.add_scalar("acc/val", val_acc, epoch)
    writer.flush()
writer.close()
# 终端启动：tensorboard --logdir runs`, codeLabel: 'TensorBoard · 标量记录', note: '除了标量，还能用 `writer.add_image` 看增强后的样本、`writer.add_histogram` 看权重分布。注释定期 `flush()`，否则进程异常退出时最后一段曲线可能写不出来。' },
          { heading: '提速与调试：AMP、profile、seed', bullets: ['**混合精度 AMP**：GPU 上用 `torch.autocast` 搭配 `GradScaler` 减少显存与带宽压力；CPU 训练不需要 AMP。先把 FP32 跑通再开 AMP。', '**随机种子**：同时固定 Python `random`、NumPy 与 PyTorch；DataLoader 的多进程和 GPU 算子可能带来细微差异，目标是可对比而不是逐位一致。', '**性能剖析**：用 `torch.profiler.profile` 找最慢算子，也先排查数据加载与 `.item()` 等同步点，再决定是否换模型。', '**检查点**：推理只需保存 `model.state_dict()` 与类别映射；断点续训还要保存 `optimizer.state_dict()` 与 epoch。'] },
        ],
        keyPoints: ['训练循环标准顺序：zero_grad → forward → loss → backward → step；评估时切 `eval()` 并用 `no_grad()`。', '完整脚本要包含种子、训练 / 验证划分、每轮验证与最佳检查点；先在小样本上确认能跑通再上全量。', '训练期工具：TensorBoard 看曲线，AMP 省显存提速，profiler 找瓶颈，检查点同时记录权重与类别映射。'],
        knowledgePoints: ['n12', 'n13'],
        quiz: [
          { q: 'PyTorch 训练循环中 `opt.zero_grad()` 的作用是？', options: ['清空输入数据', '清零上一步累积的参数梯度', '把模型切到评估模式'], answer: 1, optionFeedback: ["zero_grad 清零的是参数梯度，不是输入数据。", "", "切换评估模式用 model.eval()，zero_grad 只负责清零梯度。"], hints: ['PyTorch 的梯度默认是累加还是覆盖？', '每个 batch 的反向前先清掉上一步留下的梯度。'], explain: 'PyTorch 梯度默认累加，每轮更新前要清零，避免混入旧梯度。' },
          { q: '模型评估时为什么要使用 `torch.no_grad()`？', options: ['减少显存并避免构建计算图', '让模型训练更快', '自动提高准确率'], answer: 0, optionFeedback: ["", "no_grad 用于推理，不会加速训练；训练必须保留计算图做反向传播。", "no_grad 不会改变模型参数或准确率，只是关闭梯度记录。"], hints: ['评估只需要前向预测，不需要为反向传播保存中间结果，对吧？', '关闭计算图构建，省显存也更快。'], explain: '推理不需要反向传播，关闭梯度记录可以省显存和计算。' },
        ],
      },
      {
        title: '综合实战：图像分类项目落地',
        minutes: 16,
        intro: '最后一课把课程串起来：从数据和基线出发，训练、评估、看坏例、调参，最后把模型导出成可部署的格式，并用 Gradio 做一个可交互演示。这是把「会写模型」变成「能交付项目」的关键一步。',
        tools: ['scikit-learn', 'ONNX Runtime', 'Gradio', 'TorchScript'],
        sections: [
          { heading: '项目从基线和数据开始', paragraphs: ['先固定一份可复现的数据划分（train / val / test），写一个简单基线（例如逻辑回归或 2 层 CNN），记录准确率、F1 和训练时间。之后每次改动只改一个因素，才能判断收益来自哪里。', '检查数据泄漏：同一张图片的不同版本不要同时出现在训练和测试集；类别分布、图片尺寸和异常样本都要先统计。'] },
          { heading: '误差分析比盲目调参更有效', bullets: ['画混淆矩阵，看哪两类最容易混淆。', '把验证集预测错的样本挑出来看：是标注错误、图像模糊，还是模型没学到关键特征？', '按错误类型补数据或做增强，再决定是加容量、换模型，还是改后处理。', '记录实验：数据版本、超参数、随机种子、指标与模型路径。'] },
          { heading: '工具实战：混淆矩阵与坏例检查', paragraphs: ['准确率只有一个数字，看不出错在哪里。用 scikit-learn 的混淆矩阵和分类报告按类别拆开看，再把错例导出成图片网格，错误类型一目了然。'], code: `# 终端：pip install scikit-learn
from sklearn.metrics import classification_report, confusion_matrix

model.eval(); y_true, y_pred = [], []
with torch.no_grad():
    for xb, yb in val_loader:
        pred = model(xb.to(device)).argmax(dim=1).cpu()
        y_true.extend(yb.tolist()); y_pred.extend(pred.tolist())

print(confusion_matrix(y_true, y_pred))
print(classification_report(y_true, y_pred, digits=3))`, codeLabel: 'scikit-learn · 混淆矩阵与分类报告', note: '不想引入额外依赖时，PyTorch 也能用 `torch.bincount` 手工统计混淆矩阵；重点不是画图，而是找出哪几类最常被混淆、错例有什么共同点。' },
          { heading: '工具实战：检查点、ONNX 与 Gradio 演示', paragraphs: ['保存权重时把类别顺序一起存下来，避免线上把第 3 类当成第 8 类。ONNX 是跨框架的推理格式，导出后可以用 ONNX Runtime 在 CPU 或不同硬件上运行；Gradio 适合课程展示和收集反馈。'], code: `import torch, json

classes = [str(i) for i in range(10)]   # 换成真实类别名
torch.save({"model": model.state_dict(), "classes": classes}, "ckpt.pt")

model.eval()
dummy = torch.randn(1, 1, 28, 28)
torch.onnx.export(model, dummy, "fashion_cnn.onnx", opset_version=17)`, codeLabel: 'PyTorch · 检查点与 ONNX 导出', note: '导出 ONNX 时 `model.eval()` 一定要先调用，否则 BatchNorm / Dropout 的行为可能与推理不一致。可以用 Netron 打开 `fashion_cnn.onnx` 检查输入输出节点和算子。' },
          { heading: '把模型做成能点的演示', paragraphs: ['训练脚本和演示脚本要共用同一份预处理。验证用的 `tf` 里若有随机翻转，演示时不能直接拿来用；单独写一个不含随机增强的 `eval_tf`，并在 `predict` 里补上 batch 维。'], code: `# 终端：pip install gradio
import gradio as gr

def predict(img):
    x = eval_tf(img.convert("L")).unsqueeze(0)   # eval_tf 与验证集预处理一致
    with torch.no_grad():
        probs = torch.softmax(model(x), dim=1)[0]
    return {str(i): float(probs[i]) for i in range(10)}

gr.Interface(fn=predict, inputs=gr.Image(type="pil"), outputs=gr.Label(num_top_classes=3), title="Fashion-MNIST 分类器").launch()`, codeLabel: 'Gradio · 图像分类演示', note: '上线前至少做一次端到端冒烟测试：同一张图分别走 PyTorch 与 ONNX Runtime，确认输出形状与 top-1 类别一致；输入归一化、通道顺序和 resize 必须完全一致。' },
          { heading: '上线检查与实验记录', bullets: ['记录数据版本、随机种子、超参数、最佳验证指标与模型路径；小项目用一份 `config.json` + 文件夹命名即可，不必一开始就上重型 MLOps 平台。', '监控延迟 P50 / P95、各类别召回率、输入分布漂移与拒识率；上线先小流量或影子流量，再逐步放量。', '保留上一版权重与预处理配置，发现异常能够一键切回；回滚前不要覆盖最佳检查点。', '需要更多实验管理再看 MLflow 等方案；需要 Python API 服务再看 FastAPI，先把 TensorBoard、检查点和 ONNX 这条主线跑通。'] },
        ],
        keyPoints: ['先建立可复现基线，再单变量迭代；验证集选模型、测试集做最终报告，混淆矩阵和错例指导下一步。', '上线前固定预处理与类别映射，保存检查点并对比 PyTorch / ONNX Runtime 的端到端输出。', 'Gradio 适合演示和收集反馈；真正对外服务前，补上监控、小流量发布与可回滚的版本管理。'],
        knowledgePoints: ['n14', 'n15'],
        quiz: [
          { q: '验证集准确率不高时，最推荐的第一步是？', options: ['立刻换最大的模型', '看混淆矩阵和错例，定位错误类型', '把测试集拿来训练'], answer: 1, optionFeedback: ["还没定位错误类型就换大模型容易盲目堆算力，先看混淆矩阵和错例更有效。", "", "测试集只能用于最终评估，拿来训练会造成数据泄漏和虚高指标。"], hints: ['先别急着换更复杂的模型，应该先看看模型到底错在哪。', '看混淆矩阵和错例，判断是数据、标注还是模型偏差。'], explain: '误差分析能告诉你数据、模型还是指标定义的问题，避免盲目堆算力。' },
          { q: '模型导出上线前必须确认什么？', options: ['只保存最后一轮权重即可', '固定预处理与类别映射，并做端到端测试', '不需要记录版本'], answer: 1, optionFeedback: ["只保存权重不够，还要固定预处理、类别映射和版本信息，避免线上线下不一致。", "", "版本记录方便回滚和复现，上线前必须保留。"], hints: ['训练时和上线后，输入图片的尺寸、归一化和类别顺序如果不一样会怎样？', '固定预处理与类别映射，并做端到端推理测试。'], explain: '预处理不一致会导致线上结果与验证差异巨大，版本记录便于回滚。' },
        ],
      },
    ],
  },
  {
    id: 'python-start',
    title: 'Python 零基础起步',
    subtitle: '从变量到文件，写出第一批真正能运行的小程序',
    level: '入门',
    tag: '编程',
    minutes: 32,
    summary: '四节课走完 Python 最常用的基础：变量与类型、条件与循环、列表与字典、函数与文件。每节都有可复制运行的代码和即时小测。',
    lessons: [
      {
        title: '变量与数据类型',
        minutes: 7,
        intro: '程序首先要记住数据。变量就是给数据起一个名字，之后可以通过名字读取或修改它。这一节把最常用的四种类型和类型转换一次讲清。',
        sections: [
          { heading: '给数据起个名字', paragraphs: ['在 Python 里用等号 `=` 赋值，例如 `age = 18`，意思是把整数 18 存进变量 age。变量名建议用小写字母加下划线，例如 `user_name`、`total_score`。', '变量名不能以数字开头，也不能使用空格或加减号；`if`、`for`、`class` 这类关键字不能拿来当变量名。'] },
          { heading: '四种最常用的基础类型', bullets: ['`int` 整数：`18`、`-3`、`2026`', '`float` 小数：`3.14`、`0.5`', '`str` 字符串：`"学习不通"`、`\'hello\'`，用引号包住', '`bool` 布尔值：`True` 或 `False`，注意首字母大写'], paragraphs: ['不确定一个值是什么类型时，用 `type()` 查看。字符串和数字不能直接相加，需要先转换类型。'] },
          { heading: '输入、输出与类型转换', paragraphs: ['`input()` 读到的内容永远是字符串；要做数学计算，需要先用 `int()` 或 `float()` 转换。用 `print()` 把结果输出到屏幕。'], code: 'name = input("你的名字：")\nbirth_year = int(input("出生年份："))\nage = 2026 - birth_year\nprint("你好，" + name + "，你今年大约", age, "岁")\nprint(type(age))' },
        ],
        keyPoints: ['变量是数据的名字，命名要有含义且符合规则。', '`int`、`float`、`str`、`bool` 是最常用的四种基础类型。', '`input()` 返回字符串，数字计算前要转换类型。'],
        quiz: [
          { q: '`type(3.14)` 的结果是什么？', options: ['int', 'float', 'str'], answer: 1, explain: '带小数点的数字字面量属于 float（浮点数）。' },
          { q: '执行 `"5" + 3` 会发生什么？', options: ['得到 8', '得到 "53"', '报 TypeError'], answer: 2, explain: '字符串不能和整数直接相加，需要先用 int("5") + 3 转换。' },
        ],
      },
      {
        title: '条件与循环',
        minutes: 8,
        intro: '程序的两种基本思考方式：根据情况走不同分支（条件），以及把一件事重复做很多次（循环）。',
        sections: [
          { heading: 'if / elif / else：让程序有分岔', paragraphs: ['Python 用缩进表示代码块，冒号后面的内容要统一缩进（通常 4 个空格）。条件从上到下判断，命中一个分支后就跳过其余分支。'], code: 'score = 78\nif score >= 90:\n    print("优秀")\nelif score >= 60:\n    print("及格")\nelse:\n    print("继续加油")' },
          { heading: 'for 与 while：重复做事', paragraphs: ['`for i in range(1, 6)` 会依次取到 1、2、3、4、5（包含起点，不包含终点）。`while` 适合次数不确定、由条件控制的循环，记得让条件有机会变成 False，避免死循环。'], code: 'total = 0\nfor i in range(1, 101):\n    total = total + i\nprint("1 到 100 的和是", total)\n\ncount = 3\nwhile count > 0:\n    print("倒计时", count)\n    count = count - 1' },
          { heading: 'break 与 continue', paragraphs: ['`break` 立即结束整个循环；`continue` 跳过本轮剩余语句，直接进入下一次循环。判断数字奇偶时，可用 `i % 2 == 0`（余数为 0 表示偶数）。'] },
        ],
        keyPoints: ['缩进决定代码块，冒号不能省。', '`range(a, b)` 不包含 b；`range(n)` 从 0 到 n-1。', '`break` 跳出循环，`continue` 跳过本轮。'],
        quiz: [
          { q: '`list(range(1, 5))` 的结果是？', options: ['[1, 2, 3, 4, 5]', '[1, 2, 3, 4]', '[0, 1, 2, 3, 4]'], answer: 1, explain: 'range 的终点不包含在序列里。' },
          { q: '`if` 条件后面缩进的作用是？', options: ['让代码好看', '划分属于该条件的代码块', '加快运行速度'], answer: 1, explain: 'Python 用缩进确定代码块的归属。' },
        ],
      },
      {
        title: '列表与字典',
        minutes: 8,
        intro: '当数据不止一个时，用列表保存一组有序数据，用字典保存“名称 → 值”的对应关系。这是之后处理成绩单、名单和练习题的基础。',
        sections: [
          { heading: '列表：有顺序的一组数据', paragraphs: ['列表用方括号表示，索引从 0 开始，也可以使用负数索引从末尾取。切片 `scores[0:3]` 取前三个元素，不包含结束位置。`append()` 在末尾追加，`len()` 读取长度。'], code: 'scores = [88, 92, 75, 60]\nprint(scores[0])      # 88\nprint(scores[-1])     # 60\nprint(scores[1:3])    # [92, 75]\nscores.append(95)\nprint(len(scores))    # 5\nprint(sum(scores) / len(scores))' },
          { heading: '字典：通过名字找值', paragraphs: ['字典用花括号保存键值对。`d.get(key, 默认值)` 在键不存在时不会报错；遍历 `items()` 可以同时拿到键和值。'], code: 'student = {"name": "小明", "python": 88, "math": 91}\nprint(student["name"])\nprint(student.get("english", 0))\nfor subject, score in student.items():\n    print(subject, score)' },
          { heading: '把列表和字典组合起来', paragraphs: ['真实数据常常是“列表里放字典”。下面这段代码可以找出成绩最高的同学，并顺便练习循环与条件。'], code: 'students = [\n    {"name": "小明", "score": 88},\n    {"name": "小红", "score": 95},\n    {"name": "小刚", "score": 79},\n]\nbest = students[0]\nfor s in students:\n    if s["score"] > best["score"]:\n        best = s\nprint("最高分：", best["name"], best["score"])' },
        ],
        keyPoints: ['列表索引从 0 开始，切片不包含结束位置。', '字典用 `get` 读取可避免“键不存在”的报错。', '“列表 + 字典”是组织表格数据最常见的方式。'],
        quiz: [
          { q: '`scores = [70, 80, 90]`，`scores[-1]` 是？', options: ['70', '80', '90'], answer: 2, explain: '负索引 -1 表示最后一个元素。' },
          { q: '哪个方法可以在列表末尾添加元素？', options: ['add()', 'append()', 'push()'], answer: 1, explain: 'Python 列表使用 append() 追加到末尾。' },
        ],
      },
      {
        title: '函数与文件',
        minutes: 9,
        intro: '把重复使用的逻辑收进函数，把需要长期保存的数据写进文件。学完这一节，你已经能写出一个小型的“成绩统计器”。',
        sections: [
          { heading: '函数：给一段逻辑起个名字', paragraphs: ['用 `def` 定义函数，参数写在括号里，用 `return` 返回结果。函数让代码可以重复调用，也更容易测试。'], code: 'def average(numbers):\n    if not numbers:\n        return 0\n    return sum(numbers) / len(numbers)\n\nprint(average([80, 90, 100]))  # 90.0' },
          { heading: '文件读写：让数据留下来', paragraphs: ['使用 `with open(路径, 模式, encoding="utf-8")` 打开文件，代码块结束时文件会自动关闭。`"w"` 写入（会覆盖原文件），`"a"` 追加，`"r"` 读取。'], code: 'with open("notes.txt", "w", encoding="utf-8") as f:\n    f.write("第一行\\n第二行\\n")\n\nwith open("notes.txt", "r", encoding="utf-8") as f:\n    for line in f:\n        print(line.strip())' },
          { heading: '小项目：把成绩写进文件', paragraphs: ['把列表里的姓名和成绩按行写入 `scores.txt`，再读取并计算平均分，就是一个完整的小流程。'], code: 'scores = [("小明", 88), ("小红", 95), ("小刚", 79)]\nwith open("scores.txt", "w", encoding="utf-8") as f:\n    for name, score in scores:\n        f.write(f"{name},{score}\\n")\n\nwith open("scores.txt", "r", encoding="utf-8") as f:\n    values = [int(line.strip().split(",")[1]) for line in f if line.strip()]\nprint("平均分：", average(values))' },
        ],
        keyPoints: ['函数用 `def` 定义，用 `return` 返回结果。', '`with open(...)` 会自动关闭文件，处理中文时要写 `encoding="utf-8"`。', '遇到空列表要提前处理，避免除以 0。'],
        quiz: [
          { q: '函数中没有 `return` 时，默认返回什么？', options: ['0', 'None', '空字符串'], answer: 1, explain: 'Python 函数没有 return 时默认返回 None。' },
          { q: '读取中文文本文件时，推荐加上哪个参数？', options: ['encoding="utf-8"', 'mode="rb"', 'newline="0"'], answer: 0, explain: '指定 utf-8 编码可以避免中文乱码。' },
        ],
      },
    ],
  },
  {
    id: 'ai-study',
    title: '用 AI 学会学习',
    subtitle: '不是让 AI 替你写作业，而是把它变成一对一的陪练',
    level: '通用',
    tag: '学习方法',
    minutes: 20,
    summary: '三节课讲清楚：怎样提问、怎样用 AI 拆题纠错、怎样制定复习计划并用自测检验自己。适用于任何学科。',
    lessons: [
      {
        title: '把问题问清楚的四个要素',
        minutes: 6,
        intro: '同一个 AI，有人得到泛泛而谈的答案，有人得到能直接用的解释。差别通常不在“文笔”，而在问题里有没有交代清楚上下文。',
        sections: [
          { heading: '四要素：背景、目标、已知、输出', bullets: ['背景：你正在学什么、学到哪里（如“刚学完 Python 列表，还没学函数”）', '目标：你想弄懂什么、解决哪道题（如“理解切片为什么不算结束位置”）', '已知：你已经会什么、卡在哪一步', '输出：希望 AI 怎么回答（如“先用生活例子解释，再给 2 道由浅入深的练习，不要直接给答案”）'], paragraphs: ['把这四样写进去，回答的针对性会立刻提升。'] },
          { heading: '对比一下', paragraphs: ['模糊问法：“Python 列表怎么学？”', '清晰问法：“我是零基础，刚学会变量和 if，正在学列表。请用‘排队打饭’作类比解释索引和切片，再给我 2 道小题，先不要给答案，我做完后你帮我检查。”'] },
          { heading: '多轮追问比一次问完更有效', paragraphs: ['AI 第一遍回答不满意时，不要直接关掉：指出具体哪里没懂、让 AI 换一种讲法、要求它举反例或分步骤提问。把 AI 当作可以反复追问的老师。'] },
        ],
        keyPoints: ['提问时说明背景、目标、已知与期望输出。', '要求分步骤、先提问后提示，可以避免“看懂但不会做”。', '追问要具体指出没懂的地方。'],
        quiz: [
          { q: '下面哪一句更像高质量提问？', options: ['“帮我解释一下函数。”', '“我刚学完变量和循环，请用生活例子解释函数为什么需要参数，并给一道练习题。”', '“函数是什么？”'], answer: 1, explain: '交代了学习阶段、讲解方式和输出要求，AI 的回答会更贴合。' },
          { q: 'AI 第一次解释没听懂，最好的做法是？', options: ['直接抄答案', '指出没懂的点，请它换个类比并分步追问', '换一个完全不相关的问题'], answer: 1, explain: '多轮追问和换讲法是提高理解的有效方式。' },
        ],
      },
      {
        title: '用 AI 拆题与纠错',
        minutes: 7,
        intro: '作业和错题最有价值的部分不是最终答案，而是“为什么错”和“下次怎么避免”。这一节练习让 AI 做你的陪练，而不是答题机。',
        sections: [
          { heading: '让 AI 先提问，再给提示', paragraphs: ['遇到一道不会的题，可以这样要求：“先不要给完整答案。请一次只问我一个问题，引导我自己找到思路；我回答后再告诉我下一步。”这能保持你的思考过程。'] },
          { heading: '错题复盘三问', bullets: ['我原本的思路是什么？卡在哪一步？', '正确思路的关键转折是什么？', '下次遇到同类题，用什么信号提醒自己？'], paragraphs: ['把这三问连同原题、你的错解一起发给 AI，请它只点评思路漏洞，并再出一道同类型变式题。'] },
          { heading: '防止“看懂了”的错觉', paragraphs: ['关掉答案，用自己的话把解题过程讲一遍或写一遍；再让 AI 检查表达里有没有跳步。能独立复述出来，才算真正掌握。'] },
        ],
        keyPoints: ['先让 AI 提问和提示，保留自己的思考。', '错题复盘关注思路漏洞，而不是只记答案。', '用复述和变式题检查是否真正掌握。'],
        quiz: [
          { q: '下面哪种做法最能帮助真正学会一道错题？', options: ['把正确答案抄一遍', '让 AI 指出错解在哪一步，再做一道变式题', '把整道题背下来'], answer: 1, explain: '找到错因并迁移到变式题，才能形成可复用的解题方法。' },
          { q: '“先不要给答案，用问题引导我”属于哪种用法？', options: ['让 AI 替你完成作业', '把 AI 当作苏格拉底式陪练', '让 AI 帮你猜题'], answer: 1, explain: '通过连续提问引导自己思考，是陪练式用法。' },
        ],
      },
      {
        title: '复习计划与主动自测',
        minutes: 7,
        intro: '学习不是“看过了”，而是“以后还能想起来”。把 AI 用来生成计划、出题和自我检测，比反复看笔记更有效。',
        sections: [
          { heading: '主动回忆 + 间隔复习', paragraphs: ['合上资料，先试着回忆今天学的 3 个要点；过一天、三天、一周再各回想一次。每次回忆都是一次提取练习，比重新阅读更容易形成长期记忆。'] },
          { heading: '让 AI 当出题人', paragraphs: ['把你要复习的章节标题或关键概念发给 AI，请它按“基础题 → 应用题 → 易错题”三档各出 2 题，并说明每题考察的知识点。先做完再让它批改。'] },
          { heading: '计划要小到可以执行', paragraphs: ['把“本周复习完高数”拆成每天 25 分钟的具体任务，例如“今天复习导数定义 + 做 3 题 + 错题复盘”。一周结束后用自测正确率调整下一周安排。'] },
          { heading: '核验事实，不盲信 AI', paragraphs: ['AI 可能把概念说得似是而非，甚至编造引用。涉及公式、法规、历史事实和考试要求时，再对照教材或官方资料确认；让 AI 标出不确定之处，也是好习惯。'] },
        ],
        keyPoints: ['用主动回忆与间隔复习代替反复阅读。', '让 AI 分难度出题并解释考点，先做后看答案。', '把计划拆成每天可完成的小任务；重要事实要核验。'],
        quiz: [
          { q: '下面哪种复习方式更有利于长期记忆？', options: ['连续重读笔记 5 遍', '合上资料主动回忆，并间隔几天再测', '只看一遍老师的总结'], answer: 1, explain: '主动回忆和间隔复习能增强提取记忆的能力。' },
          { q: 'AI 给出一个没听说过的法律条文或统计数字，应该怎么办？', options: ['直接当作事实引用', '对照官方或教材资料核验', '让它再说一遍确认'], answer: 1, explain: 'AI 可能产生幻觉，重要事实必须查权威来源。' },
        ],
      },
    ],
  },
  {
    id: 'data-literacy',
    title: '数据分析第一课：读懂数据',
    subtitle: '平均数、波动与图表，三节课避开最常见的数字陷阱',
    level: '入门',
    tag: '数据分析',
    minutes: 24,
    summary: '不用背公式，先建立直觉：什么时候看平均数，什么时候看中位数；两组均值一样为什么体验完全不同；一张图怎样悄悄误导你。',
    lessons: [
      {
        title: '平均数、中位数与众数',
        minutes: 8,
        intro: '描述一组数据“大概是多少”，最常用的是平均数、中位数和众数。它们看起来简单，但选错指标会得出完全不同的结论。',
        sections: [
          { heading: '三个指标的直觉', bullets: ['平均数：所有数值相加后除以个数，适合数据比较均匀、没有极端值时。', '中位数：排序后位于正中间的数，极端值对它影响很小。', '众数：出现次数最多的数，适合观察“最常出现的结果”。'], paragraphs: ['例如一个小组 6 人的月可支配收入（元）为 1500、1600、1700、1800、2000、18000。平均数约 4433 元，但大多数人都不到 2000 元；中位数是 1750 元，更能代表“普通组员”的水平。'] },
          { heading: '怎么选', paragraphs: ['如果数据里出现明显高于或低于大多数值的“离群点”，优先看中位数，并同时说明平均数被拉高或拉低的原因。报告结论时应写清口径，不要只说“平均”。'] },
        ],
        keyPoints: ['平均数容易受极端值影响，中位数更稳健。', '众数反映最常出现的结果。', '描述数据时要说清使用的是哪个指标和统计口径。'],
        quiz: [
          { q: '团队里有 1 位千万富翁和 9 位月薪 5000 元的成员，哪项指标更能代表普通成员收入？', options: ['平均数', '中位数', '总金额'], answer: 1, explain: '极端高收入会把平均工资拉得很高，中位数不受影响。' },
          { q: '商店最常卖出的鞋码最直接对应哪个指标？', options: ['平均数', '中位数', '众数'], answer: 2, explain: '出现次数最多的值就是众数。' },
        ],
      },
      {
        title: '波动：方差与标准差',
        minutes: 8,
        intro: '两组数据的平均数可能完全一样，但一组很稳定、另一组大起大落。衡量“离散程度”的常用指标是方差和标准差。',
        sections: [
          { heading: '先看离差', paragraphs: ['每个数与平均数的差叫离差。把离差平方后求平均，得到方差；标准差是方差的算术平方根，它和原始数据单位一致，更容易解读。'] },
          { heading: '一个直观例子', paragraphs: ['A 班 5 人成绩：80、80、80、80、80，平均数 80，方差为 0，谁都没有波动。', 'B 班 5 人成绩：60、70、80、90、100，平均数仍是 80，但标准差约 14.1。平均分一样，教学安排却完全不同：A 班适合统一进度，B 班需要照顾两端。'] },
          { heading: '标准差不是越小越好', paragraphs: ['收益、成绩这类指标通常希望稳定；但在创新测试或探索性任务中，适当的差异可能意味着多样的思路。关键是结合业务问题解读波动。'] },
        ],
        keyPoints: ['平均数描述中心位置，方差 / 标准差描述波动大小。', '标准差与原始数据同单位，容易解释。', '看数据不能只看均值，还要看分布和波动。'],
        quiz: [
          { q: '两组数据平均值相同，标准差更大说明什么？', options: ['数据整体更高', '数据波动更大、更分散', '数据一定有问题'], answer: 1, explain: '标准差衡量的是离散程度，越大越分散。' },
          { q: '标准差与方差的关系是？', options: ['标准差是方差的平方根', '二者完全相等', '标准差是方差的两倍'], answer: 0, explain: '对方差开平方得到标准差，使单位与原始数据一致。' },
        ],
      },
      {
        title: '图表会说话，也会骗人',
        minutes: 8,
        intro: '同一组数据，换一种图表或截断纵轴，读者的感受可能完全相反。学会识破常见图表陷阱，是做数据分析的基本功。',
        sections: [
          { heading: '先选对图表', bullets: ['比较不同类别的数量：柱状图。', '看随时间变化的趋势：折线图。', '看部分占整体比例：饼图，且类别不要太多（通常不超过 5 类）。'], paragraphs: ['如果类别太多，用排序后的条形图比饼图更清楚。'] },
          { heading: '三个常见陷阱', bullets: ['纵轴不从 0 开始：两个本来接近的柱子会被放大成“差很多”。', '只展示有利切面：截取部分时间段或挑选部分样本，结论会失真。', '相关当成因果：冰淇淋销量和溺水人数同时上升，共同原因是天气热，而不是冰淇淋导致溺水。'] },
          { heading: '看图三步法', paragraphs: ['第一步看标题与坐标轴单位和范围；第二步看样本从哪来、是否完整；第三步再比较差异，并问一句：“有没有别的解释？”'] },
        ],
        keyPoints: ['图表类型要匹配比较、趋势或占比的目的。', '看到“差距巨大”先检查纵轴是否从 0 开始。', '相关不等于因果，还要考虑混杂因素与样本偏差。'],
        quiz: [
          { q: '把柱状图纵轴从 90 开始而不是从 0 开始，最可能造成什么效果？', options: ['看不出任何差别', '夸大柱子之间的差距', '自动变成折线图'], answer: 1, explain: '截断纵轴会让小幅差异在视觉上显得很大。' },
          { q: '“某地冰淇淋销量越高，溺水人数越多”，最合理的解释是？', options: ['吃冰淇淋会导致溺水', '天气炎热同时增加了两者', '数据肯定是假的'], answer: 1, explain: '夏季高温是共同的混杂因素，不能直接推断因果。' },
        ],
      },
    ],
  },
];

/* v0.26.0：3 门基础课自测题补齐误解反馈 + 渐进提示（与深度学习 7 课同格式） */
const BASIC_QUIZ_ENHANCEMENTS = {
  'python-start': [
    { fb: ['整数是 int，不带小数点；3.14 带有小数点，再想想。', '', 'str 是字符串，需要用引号；3.14 没有引号。'], hints: ['看数字里有没有小数点', '带小数点的数字字面量属于 float（浮点数）'] },
    { fb: ['Python 不会把字符串 "5" 自动转成数字 5。', '字符串拼接需要两边都是字符串，右边是整数。', ''], hints: ['字符串和整数能直接相加吗？', '需要先用 int("5") 把字符串转成整数'] },
    { fb: ['range 不包含终点 5，所以不会出现 5。', '', 'range(1, 5) 从 1 开始，不是从 0 开始。'], hints: ['range 的起点包含，终点不包含', '依次是 1、2、3、4'] },
    { fb: ['缩进不仅仅是好看，它决定程序语义。', '', '缩进不会加快运行速度，它决定代码块归属。'], hints: ['Python 用什么来划分代码块？', '缩进相同的一组语句属于同一个代码块'] },
    { fb: ['70 是第一个元素，用 scores[0] 取。', '80 是第二个元素，用 scores[1] 取。', ''], hints: ['负索引从末尾开始数', '-1 表示最后一个元素'] },
    { fb: ['Python 列表没有 add() 方法。', '', 'push() 是别的语言（如 JavaScript）的写法。'], hints: ['Python 列表追加元素用哪个英文单词？', 'append() 表示“追加到末尾”'] },
    { fb: ['函数没有 return 时不会自动返回 0。', '', '空字符串是 ""，不是默认返回值。'], hints: ['Python 里“没有值”用什么表示？', 'None 表示没有返回值'] },
    { fb: ['', '二进制模式读取得到的是字节，不是文本。', 'newline 控制换行符，不控制编码。'], hints: ['中文乱码通常和什么有关？', '要指定文本编码为 utf-8'] },
  ],
  'ai-study': [
    { fb: ['问题太笼统，AI 不知道你的水平和期望输出。', '', '“函数是什么”太宽泛，容易得到教科书式长回答。'], hints: ['好问题通常包含哪几个要素？', '交代背景、说明想要的形式和用途'] },
    { fb: ['直接抄答案跳过了理解过程。', '', '换不相关问题会中断当前学习线索。'], hints: ['没听懂时应该让 AI 怎么调整？', '指出没懂的地方，请它换个类比或分步解释'] },
    { fb: ['抄答案只能短期记住，无法迁移。', '', '背题遇到变式就容易卡住。'], hints: ['关键是找到“为什么错”还是“答案是什么”？', '定位错因，再做一道变式题'] },
    { fb: ['这会让 AI 直接替你完成，而不是引导思考。', '', '猜题不是学习目的，也不属于引导式用法。'], hints: ['苏格拉底式提问的特点是什么？', '用问题引导你自己一步步想出来'] },
    { fb: ['连续重读容易产生熟悉感，但不等于能回忆。', '', '只看一遍总结太被动，记忆不牢。'], hints: ['主动回忆 + 间隔再测，哪种复习更有效？', '合上资料先自己回忆，过几天再测'] },
    { fb: ['AI 可能编造条文或数据，不能直接引用。', '', '让 AI 重复一遍并不能验证真假。'], hints: ['重要事实需要查哪里？', '用官方或教材等权威来源核验'] },
  ],
  'data-literacy': [
    { fb: ['平均数会被千万富翁显著拉高，不能代表普通人。', '', '总金额只反映总量，不反映普通成员的典型水平。'], hints: ['哪个指标不受极端值影响？', '把收入排序后取中间位置的数'] },
    { fb: ['平均数会被极端尺码拉偏，不是“最常见”。', '中位数是排序后中间的尺码，不是出现次数最多的。', ''], hints: ['“最常见”对应哪个统计量？', '出现次数最多的值叫众数'] },
    { fb: ['平均值相同不代表整体更高。', '', '标准差大不代表数据错误，只说明更分散。'], hints: ['标准差衡量离散程度还是集中趋势？', '标准差越大，数据越分散'] },
    { fb: ['', '标准差和方差不相等，差一个平方根。', '标准差不是方差的两倍。'], hints: ['标准差是方差的什么运算？', '开平方'] },
    { fb: ['截断纵轴会让差距看起来更明显，不是没差别。', '', '纵轴变化不会改变图表类型。'], hints: ['纵轴不从 0 开始时，柱子高度差会被怎样影响？', '视觉上放大了柱子之间的差距'] },
    { fb: ['相关不等于因果，不能直接说冰淇淋导致溺水。', '', '不能因为解释不了就断言数据是假的。'], hints: ['有没有第三个变量同时影响两者？', '夏天天气热，既让人买冰淇淋也让人去游泳'] },
  ],
};
for (const course of BUILTIN_COURSES) {
  const enh = BASIC_QUIZ_ENHANCEMENTS[course.id];
  if (!enh) continue;
  let i = 0;
  for (const lesson of course.lessons) for (const q of (lesson.quiz || [])) {
    const e = enh[i++];
    if (!e) continue;
    q.optionFeedback = e.fb;
    q.hints = e.hints;
  }
}
