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
        quizKps: ['n2', 'n2'],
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
        quizKps: ['n3', 'n4'],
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
        quizKps: ['n7', 'n6'],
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
        quizKps: ['n9', 'n8'],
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
        quizKps: ['n10', 'n11'],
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
        quizKps: ['n12', 'n13'],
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
        quizKps: ['n14', 'n15'],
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
  {
    id: 'ml-basics',
    title: '机器学习基础：从数据到模型',
    subtitle: '7 节 2D 互动课，把线性回归、逻辑回归、过拟合、树模型、聚类与评估讲成一条主线',
    level: '进阶基础',
    tag: '机器学习',
    minutes: 78,
    summary: '面向已会 Python 与基础数学的同学：用 3 个 2D 可交互实验（线性回归梯度下降、逻辑回归决策边界、K-Means 聚类）串起监督学习、无监督学习与模型评估。每节配可运行代码、关键要点和带误解反馈的自测题。',
    graph: {
      nodes: [
        { id: 'ml1', name: '机器学习与泛化', desc: '从数据中学习规律，并用没见过的数据检验泛化能力。', lesson: 0, row: 0 },
        { id: 'ml2', name: '线性回归', desc: '用直线（超平面）拟合连续目标，最小化均方误差。', lesson: 1, row: 1 },
        { id: 'ml3', name: '梯度下降', desc: '沿损失函数负梯度迭代更新参数，学习率控制步长。', lesson: 1, row: 2 },
        { id: 'ml4', name: '逻辑回归', desc: '线性得分经 Sigmoid 变成概率，用交叉熵学习分类边界。', lesson: 2, row: 1 },
        { id: 'ml5', name: '过拟合与偏差方差', desc: '模型太复杂会记住噪声；用验证集和正则化控制复杂度。', lesson: 3, row: 2 },
        { id: 'ml6', name: '决策树与集成学习', desc: '按特征阈值递归划分数据；随机森林与提升树组合多棵树。', lesson: 4, row: 1 },
        { id: 'ml7', name: 'K-Means 聚类', desc: '无标签数据按距离分成 K 簇，迭代分配样本与更新中心。', lesson: 5, row: 2 },
        { id: 'ml8', name: '评估指标与项目流程', desc: '按业务选择指标，先建基线，警惕数据泄漏与只调一次测试集。', lesson: 6, row: 1 },
      ],
      edges: [['ml1', 'ml2'], ['ml2', 'ml3'], ['ml2', 'ml4'], ['ml4', 'ml5'], ['ml4', 'ml6'], ['ml5', 'ml6'], ['ml1', 'ml7'], ['ml6', 'ml8'], ['ml7', 'ml8']],
    },
    lessons: [
      {
        title: '机器学习是什么：从数据到决策',
        minutes: 9,
        intro: '机器学习不是让程序背答案，而是让程序从样本里找规律，并能对没见过的输入做出可靠预测。先建立任务、特征、标签、泛化这条主线。',
        sections: [
          { heading: '三种任务类型', bullets: ['**监督学习**：训练数据带标签，如根据房屋面积、地段预测房价（回归）或预测是否违约（分类）。', '**无监督学习**：没有标签，只从数据分布里发现结构，如聚类、降维。', '**强化学习**：智能体与环境交互，根据奖励信号学习策略。'], paragraphs: ['分类预测离散类别，回归预测连续数值。选错任务类型，后面所有指标和模型都会跑偏。'] },
          { heading: '特征、标签与泛化', paragraphs: ['特征（feature）是描述样本的输入，例如面积、房龄、房间数；标签（label）是希望预测的目标。模型在训练集上最小化损失，但真正关心的是在未见过的数据上仍然表现好，这叫泛化。', '如果把训练集答案背下来却不会做新题，就是过拟合。因此任何模型都要留出验证集或测试集。'] },
          { heading: '第一个可运行例子：查表 vs 学习', paragraphs: ['下面用纯 Python 统计训练集中“面积大于 80 平米”的房价均值，作为最简单基线；它没有学习复杂关系，但能帮你判断更复杂模型是否真的带来提升。'], code: 'train = [(60, 120), (85, 210), (110, 260), (55, 105), (95, 235)]\nthreshold = 80\nbig = [price for area, price in train if area > threshold]\nsmall = [price for area, price in train if area <= threshold]\nprint("大于 80 平米均价：", sum(big) / len(big))\nprint("小于等于 80 平米均价：", sum(small) / len(small))', codeLabel: 'Python · 最简单的规则基线' },
        ],
        keyPoints: ['监督学习有标签，无监督学习没有标签；分类看类别，回归看数值。', '特征描述输入，标签是要预测的答案。', '泛化能力必须在未见过的数据上评估，不能只看训练集。'],
        quiz: [
          { q: '根据历史数据预测一套房子的成交价格，属于哪类任务？', options: ['回归', '分类', '聚类'], answer: 0, explain: '成交价格是连续数值，预测数值属于回归任务。', optionFeedback: ['', '分类预测的是离散类别（如“是否成交”），而房价是连续数值。', '聚类是无监督学习，没有成交价格这个标签可用。'], hints: ['看要预测的目标是离散类别还是连续数值。', '数值型目标（价格、销量、温度）通常是回归。'] },
          { q: '模型在训练集上准确率 100%，在测试集上只有 55%，最可能是什么问题？', options: ['测试集标签错了', '模型过拟合', '学习率太小'], answer: 1, explain: '训练集很好、测试集明显变差，典型原因是模型记住了训练数据而没有学到可泛化的规律。', optionFeedback: ['不能先假设测试集出错，应先检查训练/测试差距。', '', '学习率太小通常表现为都学得慢，不会造成这么大的训练与测试差距。'], hints: ['比较训练表现和测试表现的差距。', '训练集近乎满分、测试集明显变差，是过拟合的典型信号。'] },
        ],
      },
      {
        title: '线性回归：用直线预测数值',
        minutes: 12,
        intro: '线性回归是所有回归模型的起点：用特征加权和加偏置预测数值，用均方误差衡量误差，用梯度下降找到更好的参数。',
        sections: [
          { heading: '模型与损失函数', paragraphs: ['线性回归假设 $\\hat{y} = w x + b$（多特征时 $\\hat{y} = w^\\top x + b$）。均方误差（MSE）把每个样本的残差平方后求平均：$L = \\frac{1}{n}\\sum_i (\\hat{y}_i - y_i)^2$。平方让正负误差都变成正数，并重罚大误差。'] },
          { heading: '梯度下降怎么更新', paragraphs: ['对 $w$ 和 $b$ 分别求偏导：$\\frac{\\partial L}{\\partial w} = \\frac{2}{n}\\sum_i (\\hat{y}_i - y_i)x_i$，$\\frac{\\partial L}{\\partial b} = \\frac{2}{n}\\sum_i (\\hat{y}_i - y_i)$。每次沿负梯度走一小步：$w \\leftarrow w - \\eta \\frac{\\partial L}{\\partial w}$。学习率 $\\eta$ 太大可能震荡，太小收敛很慢。'], code: 'import numpy as np\nx = np.array([-1.0, -0.5, 0.0, 0.5, 1.0])\ny = 1.6 * x + 0.4\nw, b, lr = 0.0, 0.0, 0.1\nfor step in range(200):\n    pred = w * x + b\n    err = pred - y\n    gw = 2 * np.mean(err * x)\n    gb = 2 * np.mean(err)\n    w -= lr * gw\n    b -= lr * gb\nprint("w, b =", round(w, 3), round(b, 3))', codeLabel: 'NumPy · 一元线性回归梯度下降' },
          { heading: '在上方实验里观察什么', paragraphs: ['先不点训练：初始直线明显偏离散点。点「梯度下降一步」看 MSE 是否下降；把学习率调到 0.8 观察震荡；提高噪声后，直线不再穿过所有点，而会选择总体误差最小的位置。'] },
        ],
        keyPoints: ['线性回归预测连续值，损失函数常用均方误差。', '梯度告诉参数该往哪个方向调；学习率控制每次调的幅度。', '线性回归对离群值敏感，因为误差被平方放大。'],
        quiz: [
          { q: '线性回归中，学习率设置得过大最可能出现什么现象？', options: ['参数震荡甚至发散，损失变大', '模型变成分类模型', '特征数量自动减少'], answer: 0, explain: '步长太大会跨过谷底，使损失来回震荡甚至越来越大。', optionFeedback: ['', '学习率只影响优化步长，不会改变模型类型。', '学习率与特征选择无关。'], hints: ['想一想在谷底附近迈太大的步子会怎样。', '步长过大会越过最低点，来回震荡。'] },
          { q: '为什么线性回归常用均方误差而不是直接最小化残差之和？', options: ['因为正负残差相加会抵消', '因为 MSE 不需要标签', '因为 MSE 只适用于分类'], answer: 0, explain: '直接求和时正负误差可能抵消，模型可能“看起来误差为 0”却毫无预测能力；平方后所有误差为正且放大错误。', optionFeedback: ['', 'MSE 需要用真实标签 y 计算残差。', 'MSE 用于回归；分类通常用交叉熵。'], hints: ['把 +5 和 -5 两个误差直接相加会得到什么？', '平方可以让正负误差都为正，并重罚大误差。'] },
        ],
      },
      {
        title: '逻辑回归：从概率到分类',
        minutes: 12,
        intro: '逻辑回归名字里有“回归”，实际是分类模型：先把线性得分用 Sigmoid 变成 0–1 的概率，再用交叉熵损失学习分类边界。',
        sections: [
          { heading: 'Sigmoid 把得分变成概率', paragraphs: ['给定特征 $x$，先算线性得分 $z = w^\\top x + b$，再取 $\\sigma(z) = \\frac{1}{1 + e^{-z}}$。输出越接近 1 越可能属于正类，越接近 0 越可能属于负类。默认判定阈值是 0.5，但可以根据业务调整。'] },
          { heading: '交叉熵与决策边界', paragraphs: ['交叉熵损失 $- [y\\log p + (1-y)\\log(1-p)]$ 会重罚“非常自信但答错”的预测。训练完成后，$p=0.5$ 的等高线就是线性决策边界。阈值改成 0.3 会把更多样本判为正类，召回率上升但误报也可能增加。'], code: 'import numpy as np\nX = np.array([[-1.0, -0.6], [0.8, 0.5], [-0.5, -0.4], [0.6, 0.7]])\ny = np.array([0, 1, 0, 1])\nw = np.zeros(2); b = 0.0\ndef sigmoid(z): return 1 / (1 + np.exp(-z))\nfor _ in range(500):\n    p = sigmoid(X @ w + b)\n    grad_w = X.T @ (p - y) / len(y)\n    grad_b = np.mean(p - y)\n    w -= 0.5 * grad_w; b -= 0.5 * grad_b\nprint(np.round(sigmoid(X @ w + b), 3))', codeLabel: 'NumPy · 逻辑回归梯度下降' },
          { heading: '在上方实验中动手', paragraphs: ['切换判定阈值 0.3 / 0.5 / 0.7，看背景颜色与等高线如何移动；点「自动训练」观察交叉熵损失下降、准确率提高。逻辑回归只能给出线性边界，非线性问题需要特征变换或更复杂模型。'] },
        ],
        keyPoints: ['逻辑回归 = 线性得分 + Sigmoid，输出正类概率。', '分类阈值可以调，不一定用 0.5；阈值影响精确率与召回率。', '交叉熵是分类的常用损失；决策边界是线性的。'],
        quiz: [
          { q: '逻辑回归输出 0.8 表示什么？', options: ['样本一定属于正类', '模型估计该样本属于正类的概率为 0.8', '预测值就是 0.8 的连续数值'], answer: 1, explain: 'Sigmoid 输出的是概率估计，还需要按阈值（默认 0.5）转成类别。', optionFeedback: ['概率 0.8 不是 100% 确定；仍有 20% 可能属于负类。', '', '逻辑回归输出概率用于分类，不是把 0.8 当连续目标做回归。'], hints: ['Sigmoid 的输出范围是 0 到 1。', '它表示属于正类的概率。'] },
          { q: '把判定阈值从 0.5 降到 0.3，最可能的变化是？', options: ['更多样本被判为正类，召回率可能上升', '模型参数量减少', '训练损失一定变成 0'], answer: 0, explain: '阈值降低意味着更容易判为正类，正类召回通常会上升，但误报（假阳性）也可能增加。', optionFeedback: ['', '阈值只是推理时的判定线，不会改变模型参数。', '阈值不会让训练损失归零。'], hints: ['阈值 0.3 比 0.5 更容易达到还是更难达到？', '更多样本会越过阈值被判为正类。'] },
        ],
      },
      {
        title: '过拟合、偏差与方差',
        minutes: 10,
        intro: '模型不是越复杂越好。欠拟合学得太粗，过拟合把训练数据里的噪声也背了下来。理解偏差与方差，才能知道下一步该加特征还是该做正则化。',
        sections: [
          { heading: '用训练集 / 验证集 / 测试集分开看', paragraphs: ['训练集用来更新参数，验证集用来调超参数（如复杂度、正则强度），测试集只在最后评估一次。如果不断用测试集调参，测试集就变成了训练集，报告出来的分数会虚高。'] },
          { heading: '偏差、方差与正则化', bullets: ['**高偏差（欠拟合）**：训练集和验证集都差，模型太简单，需要更强模型或更多特征。', '**高方差（过拟合）**：训练集很好、验证集明显差，需要更多数据、简化模型、正则化或早停。', '**L2 正则**：在损失里加入 $\\lambda \\|w\\|^2$，抑制权重过大；$\\lambda$ 越大约束越强。'], code: 'import numpy as np\nrng = np.random.default_rng(0)\nx = rng.uniform(-1, 1, 40)\ny = 1.6 * x + 0.4 + rng.normal(0, 0.2, 40)\n# 简单对比：1 次多项式 vs 7 次多项式在验证集上的 MSE\ntrain, val = slice(0, 28), slice(28, 40)\nfor deg in [1, 7]:\n    coef = np.polyfit(x[train], y[train], deg)\n    train_mse = np.mean((np.polyval(coef, x[train]) - y[train]) ** 2)\n    val_mse = np.mean((np.polyval(coef, x[val]) - y[val]) ** 2)\n    print(deg, "训练 MSE", round(train_mse, 3), "验证 MSE", round(val_mse, 3))', codeLabel: 'NumPy · 对比不同复杂度的训练 / 验证误差' },
        ],
        keyPoints: ['不能只看训练误差；要留出验证集观察泛化。', '高偏差 = 学得太简单；高方差 = 对训练数据太敏感。', '正则化、早停、更多数据和简化模型都能缓解过拟合。'],
        quiz: [
          { q: '训练误差很低、验证误差比训练误差高很多，说明模型最可能处于什么状态？', options: ['高偏差（欠拟合）', '高方差（过拟合）', '数据没有标签'], answer: 1, explain: '训练好、验证差是典型的过拟合（高方差）表现。', optionFeedback: ['欠拟合通常是训练误差和验证误差都高。', '', '训练和验证都有标签才能算误差。'], hints: ['比较训练误差与验证误差的差距。', '差距大说明模型对训练集过度适应。'] },
          { q: '下列哪种做法最可能缓解过拟合？', options: ['使用更复杂的网络并训练更久', '增加 L2 正则化或早停', '删除验证集并把验证数据加入训练'], answer: 1, explain: 'L2 正则化和早停都限制模型过度贴合训练集；把验证集并进训练会失去评估泛化的依据。', optionFeedback: ['更复杂、更久训练通常会加重过拟合。', '', '这样会让模型失去独立验证集，无法可靠评估泛化。'], hints: ['哪种做法是在限制模型复杂度？', '正则化或早停能抑制模型把训练噪声背下来。'] },
        ],
      },
      {
        title: '决策树与集成学习',
        minutes: 10,
        intro: '决策树通过一连串“特征是否大于阈值”的问题把数据分到叶子，直观且能处理非线性。单棵树容易过拟合，于是有了随机森林与梯度提升树。',
        sections: [
          { heading: '树如何选择划分', paragraphs: ['每次选一个特征和阈值，把数据分成两份，让子节点更“纯”。分类树常用基尼不纯度或信息增益，回归树常用平方误差下降。树越深、叶子越多，模型越复杂，也越容易记住噪声。'] },
          { heading: '集成：三个臭皮匠', bullets: ['**随机森林（Bagging）**：对样本和特征做随机采样训练多棵深树，投票或取平均，主要降低方差。', '**梯度提升树（Boosting）**：一棵接一棵训练浅树，每棵新树拟合前面模型的残差，逐步降低偏差。', '**调参重点**：最大深度、叶子最小样本数、学习率与树数量。'], code: 'def gini(labels):\n    n = len(labels)\n    if n == 0: return 0.0\n    p1 = sum(labels) / n\n    return 1 - p1 ** 2 - (1 - p1) ** 2\nleft = [0, 0, 1, 0]\nright = [1, 1, 1, 0]\nweighted = (len(left) * gini(left) + len(right) * gini(right)) / (len(left) + len(right))\nprint("划分后的加权基尼不纯度：", round(weighted, 3))', codeLabel: 'Python · 基尼不纯度手算' },
        ],
        keyPoints: ['决策树按特征阈值递归划分，天然能拟合非线性与特征交互。', '随机森林靠 Bagging 降方差；提升树靠逐轮拟合残差降偏差。', '单棵深树容易过拟合，需要剪枝、限制深度或集成。'],
        quiz: [
          { q: '随机森林通常通过哪种方式降低模型方差？', options: ['只训练一棵很深的树', '对样本和特征随机采样训练多棵树并集成', '删除所有特征只留标签'], answer: 1, explain: '随机森林通过 Bagging 引入随机性，让多棵树的误差相互抵消，从而降低方差。', optionFeedback: ['单棵很深树方差通常很大。', '', '没有特征就无法训练模型。'], hints: ['“森林”意味着很多棵树。', '每棵树用不同的随机样本/特征子集训练，最后投票或平均。'] },
          { q: '与随机森林相比，梯度提升树的主要思路是？', options: ['让每棵新树拟合前面模型的残差', '把树的数量固定为 1', '只使用无标签数据'], answer: 0, explain: 'Boosting 串行训练，每轮新树关注前面模型还没拟合好的残差，逐步降低偏差。', optionFeedback: ['', 'Boosting 通常有多棵树，串行叠加。', '监督树模型需要标签。'], hints: ['Boosting 的关键词是“串行纠正错误”。', '新树拟合当前模型的残差。'] },
        ],
      },
      {
        title: 'K-Means 聚类：无监督学习',
        minutes: 11,
        intro: '当数据没有标签时，可以按相似度把它们分成若干簇。K-Means 是最常用的聚类算法：反复做“把点分给最近的中心”和“把中心移到簇的平均位置”两步。',
        sections: [
          { heading: '算法两步循环', bullets: ['**分配**：每个样本点分给距离最近的簇中心。', '**更新**：把每个簇中心移动到该簇所有点的平均值。', '**停止**：中心几乎不再变化，或达到最大迭代次数。'], paragraphs: ['K-Means 最小化的目标是簇内平方和 $\\text{inertia} = \\sum_i \\|x_i - \\mu_{c(i)}\\|^2$。每次迭代都会让 inertia 不增，但可能停在局部最优。'] },
          { heading: '如何选 K 与注意点', paragraphs: ['可以画“K–inertia”肘部图：再增加 K 时 inertia 下降明显变缓的位置通常是不错的候选。K-Means 对特征尺度敏感，做之前应先标准化；对离群值也敏感。'], code: 'import numpy as np\nrng = np.random.default_rng(0)\nX = np.vstack([rng.normal(-1, .25, (20, 2)), rng.normal(1, .25, (20, 2))])\ncenters = np.array([[-.5, -.5], [.5, .5]])\nfor step in range(5):\n    dist = ((X[:, None, :] - centers[None, :, :]) ** 2).sum(axis=2)\n    labels = dist.argmin(axis=1)\n    centers = np.array([X[labels == k].mean(axis=0) for k in range(2)])\nprint(np.round(centers, 2))', codeLabel: 'NumPy · K-Means 两步循环' },
          { heading: '在上方实验里动手', paragraphs: ['先选 K=3 点「自动迭代」，看三个簇中心如何移动到簇中心；再把 K 改成 2 或 4，比较 inertia 的变化；点击画布添加新点，观察最近的簇中心被拉向哪里。'] },
        ],
        keyPoints: ['K-Means 交替执行“分配样本”和“更新中心”，最小化簇内平方和。', 'K 需要预先指定，可以用肘部法辅助选择。', '特征要先标准化；算法对初始化与离群值敏感。'],
        quiz: [
          { q: 'K-Means 每一轮迭代包含哪两个核心步骤？', options: ['先计算梯度，再反向传播', '先把样本分配给最近中心，再把中心更新为簇均值', '先删除离群点，再训练决策树'], answer: 1, explain: 'K-Means 就是交替做分配（assign）与更新（update）两步。', optionFeedback: ['梯度与反向传播是神经网络优化，不是 K-Means 的步骤。', '', 'K-Means 本身不删除点，也不使用决策树。'], hints: ['回忆算法里的“分配”和“更新”。', '中心的位置等于它负责样本的平均值。'] },
          { q: '做 K-Means 前为什么要先对特征做标准化？', options: ['因为距离计算会被数值范围大的特征主导', '因为不标准化就无法计算平均值', '因为标准化能自动决定 K'], answer: 0, explain: 'K-Means 依赖欧氏距离；量纲大的特征会压过量纲小的特征，标准化让各特征处于可比尺度。', optionFeedback: ['', '平均值任何数值都能算，关键是距离尺度。', '标准化不会自动选择簇数 K。'], hints: ['K-Means 用什么衡量“近”？', '如果收入是万元、年龄是岁，距离会被谁主导？'] },
        ],
      },
      {
        title: '模型评估与项目流程',
        minutes: 14,
        intro: '把模型送进真实业务之前，要回答三个问题：用什么指标衡量？和什么基线比较？数据有没有泄漏？这一节把评估指标和完整项目流程串起来。',
        sections: [
          { heading: '分类指标：别只看准确率', paragraphs: ['类别不平衡时，准确率会骗人：100 个样本里只有 5 个正例，全猜负例也有 95% 准确率。此时应看精确率（预测为正里真正为正的比例）、召回率（真正正例里被找出来的比例）和 F1（两者调和平均）。'] },
          { heading: '数据泄漏与正确流程', bullets: ['先划分训练 / 验证 / 测试集，再做标准化、缺失值填充、特征选择等预处理，避免测试信息泄漏进训练。', '时间序列数据要按时间切分，不能随机打乱。', '先建立一个简单基线（如多数类、均值、规则），再判断复杂模型是否值得上线。'], code: 'def precision_recall(y_true, y_pred):\n    tp = sum(t == 1 and p == 1 for t, p in zip(y_true, y_pred))\n    fp = sum(t == 0 and p == 1 for t, p in zip(y_true, y_pred))\n    fn = sum(t == 1 and p == 0 for t, p in zip(y_true, y_pred))\n    precision = tp / (tp + fp) if tp + fp else 0.0\n    recall = tp / (tp + fn) if tp + fn else 0.0\n    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0\n    return precision, recall, f1\ny_true = [1, 0, 1, 1, 0, 0, 1]\ny_pred = [1, 0, 0, 1, 0, 1, 1]\nprint([round(x, 3) for x in precision_recall(y_true, y_pred)])', codeLabel: 'Python · 精确率 / 召回率 / F1 手算' },
          { heading: '一个完整项目清单', bullets: ['1. 定义业务问题和成功指标（如“把逾期召回率提升到 80%，同时精确率不低于 60%”）。', '2. 收集数据并检查代表性、标签质量与泄漏风险。', '3. 先建基线，再迭代模型；每次只改一个变量并记录验证结果。', '4. 在测试集上只评估一次；上线后持续监控数据分布与指标漂移。'] },
        ],
        keyPoints: ['类别不平衡时看精确率、召回率、F1，而不只看准确率。', '预处理必须只在训练集上拟合，再应用到验证 / 测试集。', '先建基线，再判断复杂模型是否真的值得上线。'],
        quiz: [
          { q: '100 个样本中有 5 个正例，模型把所有样本都预测为负类，准确率是多少？', options: ['95%', '5%', '50%'], answer: 0, explain: '95 个负例全部猜对，准确率 95/100 = 95%，但一个正例都没找到，召回率为 0。', optionFeedback: ['', '这是正例比例，不是准确率。', '准确率不是两类各占一半。'], hints: ['准确率 = 预测正确的样本数 / 总样本数。', '95 个负例都猜对，5 个正例全漏掉。'] },
          { q: '在划分训练集和测试集之前就对全量数据做标准化，会引起什么问题？', options: ['训练速度变慢', '数据泄漏，测试集信息提前进入训练', '模型参数量变多'], answer: 1, explain: '用全量数据的均值/方差做标准化会把测试集分布信息带入训练，导致评估结果偏乐观，这叫数据泄漏。', optionFeedback: ['标准化本身不会明显拖慢训练。', '', '标准化不改变参数量。'], hints: ['测试集应该只用来评估，不应该影响训练过程。', '全量均值/方差包含测试集信息，属于泄漏。'] },
        ],
      },
    ],
  },
  {
    id: 'data-science',
    title: '数据科学实战：从原始数据到决策',
    subtitle: '7 节 2D 互动课，练清洗、EDA、特征工程、A/B 实验、基线与数据故事',
    level: '进阶基础',
    tag: '数据科学',
    minutes: 76,
    summary: '把“拿到一张表”到“给出可执行建议”的完整链路走一遍：问题定义、数据清洗、描述统计与离群值、特征与相关性、A/B 检验、预测基线、上线监控。配 2 个 2D 交互实验与可运行 Python 示例。',
    graph: {
      nodes: [
        { id: 'ds1', name: '问题定义与指标', desc: '先定义业务问题和成功指标，再决定收集什么数据。', lesson: 0, row: 0 },
        { id: 'ds2', name: '数据清洗', desc: '处理缺失值、重复值与异常值，保留可追溯的清洗口径。', lesson: 1, row: 1 },
        { id: 'ds3', name: '描述统计与 EDA', desc: '用均值、中位数、分位数与图表理解分布，警惕离群值。', lesson: 2, row: 2 },
        { id: 'ds4', name: '特征工程', desc: '把原始字段转成模型可用的数值特征，并避免数据泄漏。', lesson: 3, row: 1 },
        { id: 'ds5', name: '相关性与因果', desc: '相关不等于因果；识别混杂变量，优先用实验验证。', lesson: 3, row: 2 },
        { id: 'ds6', name: '抽样与 A/B 检验', desc: '用样本推断总体；两比例 z 检验与置信区间判断实验差异。', lesson: 4, row: 1 },
        { id: 'ds7', name: '预测基线与评估', desc: '先建简单基线，再迭代模型；按业务指标选择评估方式。', lesson: 5, row: 2 },
        { id: 'ds8', name: '数据故事与监控', desc: '把结论讲成可执行建议，并持续监控数据与模型漂移。', lesson: 6, row: 1 },
      ],
      edges: [['ds1', 'ds2'], ['ds2', 'ds3'], ['ds3', 'ds4'], ['ds4', 'ds5'], ['ds5', 'ds6'], ['ds6', 'ds7'], ['ds7', 'ds8'], ['ds1', 'ds8']],
    },
    lessons: [
      {
        title: '数据科学工作流与问题定义',
        minutes: 9,
        intro: '数据分析最常见的失败不是代码写错，而是一开始就问错了问题。先定义决策、指标与约束，再决定要取哪些数据。',
        sections: [
          { heading: '五步工作流', bullets: ['**定义问题**：谁要做什么决策？现状是什么？', '**确定指标**：用哪个可量化指标判断成功与失败？', '**采集与清洗**：取数、核对口径、处理缺失与异常。', '**分析与建模**：描述、实验或预测，并验证假设。', '**交付与监控**：给出可执行建议，上线后持续观察。'] },
          { heading: '好指标的标准', paragraphs: ['指标要具体、可计算、和决策相关。例如“提升用户满意度”太模糊；“把新用户 7 日内完成首课的比例从 35% 提升到 45%”才可执行。还要提前说明分母、时间窗口和数据来源，避免团队各算各的。'] },
          { heading: '一个可复用的取数检查', paragraphs: ['拿到数据表后先看行数、唯一键、时间范围和关键字段缺失率。下面代码用一个字典列表模拟检查。'], code: 'rows = [\n    {"user_id": 1, "days": 7, "completed": 1},\n    {"user_id": 2, "days": 7, "completed": 0},\n    {"user_id": 2, "days": 7, "completed": 0},\n]\nunique_users = {r["user_id"] for r in rows}\ncompleted_rate = sum(r["completed"] for r in rows) / len(rows)\nprint("总行数", len(rows), "唯一用户", len(unique_users))\nprint("完成率（未去重口径）", round(completed_rate, 3))', codeLabel: 'Python · 先核对行数与口径' },
        ],
        keyPoints: ['先明确业务决策与成功指标，再开始取数分析。', '指标要写清分子、分母、时间窗口与数据来源。', '拿到数据先检查行数、唯一键、缺失和口径。'],
        quiz: [
          { q: '下面哪个指标最适合衡量“新用户导学流程”是否成功？', options: ['页面颜色好不好看', '新用户 7 日内完成首课的比例', '数据库表的总数量'], answer: 1, explain: '它明确了人群（新用户）、时间窗口（7 日）、行为（完成首课）和计算方式（比例），可直接指导决策。', optionFeedback: ['审美偏好无法量化，也不直接对应学习目标。', '', '表的数量与用户是否完成首课无关。'], hints: ['好指标要能对应具体人群、行为和可量化结果。', '找带时间窗口和完成比例的那个选项。'] },
          { q: '计算“课程完成率”时，为什么必须先说清分母？', options: ['因为分母不同算出的比例含义不同', '因为分母决定程序运行速度', '因为分母必须总是 100'], answer: 0, explain: '分母可以是全体注册用户、打开课程的用户或购买用户；不同口径的完成率可能差异巨大，不能混着比较。', optionFeedback: ['', '计算口径与运行速度无关。', '分母是实际统计对象数量，不一定等于 100。'], hints: ['想想“所有注册用户”和“打开课程的用户”算出的完成率一样吗？', '分母决定你在对谁统计。'] },
        ],
      },
      {
        title: '数据清洗：缺失值、异常值与重复值',
        minutes: 11,
        intro: '真实数据总是脏的：空值、重复提交、录入错误、单位不一致。清洗的目标不是把数据改得“好看”，而是让后续统计与模型可信、可复现。',
        sections: [
          { heading: '缺失值怎么处理', bullets: ['先判断缺失机制：完全随机缺失、与某个特征相关、还是与目标相关。', '缺失比例很低且随机：可删除行或按中位数/众数填充。', '缺失本身有信息：单独增加“是否缺失”标记列，再填充。'], paragraphs: ['不要不加思考地用 0 填充所有缺失值：温度缺失填 0 度会引入明显偏差。'] },
          { heading: '异常值与重复值', paragraphs: ['异常值可能是录入错误，也可能是真实的重要极端事件。常用识别方法：IQR 规则（超出 $Q1 - 1.5\\text{IQR}$ 或 $Q3 + 1.5\\text{IQR}$）或 Z 分数。处理前要核实来源，不要为了“均值好看”随意删除真实数据。', '重复行先按业务主键（如用户 ID + 日期）去重，并记录去掉了多少条。'] },
          { heading: '可复现的清洗脚本', paragraphs: ['清洗过程要写成代码并保留每一步的数量变化，方便复查与回滚。'], code: 'import statistics\nages = [18, 22, 25, 27, 29, 31, 34, 999]\ns = sorted(ages)\nq1 = statistics.median(s[:len(s)//2])\nq3 = statistics.median(s[(len(s)+1)//2:])\niqr = q3 - q1\nlow, high = q1 - 1.5 * iqr, q3 + 1.5 * iqr\nclean = [v for v in ages if low <= v <= high]\nprint("异常界：", low, high, "清洗后：", clean)', codeLabel: 'Python · IQR 异常值过滤' },
        ],
        keyPoints: ['先理解缺失机制，再决定删除、填充或加缺失标记。', '异常值要核实业务含义；IQR 和 Z 分数只是识别工具，不是删除理由。', '清洗脚本要保留口径和数量日志，确保可复现。'],
        quiz: [
          { q: '某特征约 30% 的数据缺失，而且缺失用户本身完成率更低，最合适的处理是？', options: ['直接删除所有缺失行，不记录', '增加“是否缺失”标记列，再根据业务选择填充策略', '全部填 0 并当作真实观测值'], answer: 1, explain: '缺失可能本身携带信息；加标记列并审慎填充能减少偏差，也保留缺失信号。', optionFeedback: ['直接删掉 30% 可能让样本失去代表性，而且缺失与结果相关。', '', '把 0 当真实观测值会扭曲分布和均值。'], hints: ['缺失和完成率相关，说明“缺失”本身可能是信号。', '要保留缺失信号，同时避免删掉太多样本。'] },
          { q: '使用 IQR 规则发现若干异常值后，正确的下一步是？', options: ['立即全部删除', '先核实是否为录入错误或真实极端事件，再记录并决定处理方式', '把所有异常值改成均值'], answer: 1, explain: '异常值可能是真实事件，盲目删除会丢失信息；核实原因并记录处理规则更可靠。', optionFeedback: ['真实极端值（如大额订单）被删掉会低估风险。', '', '改成均值会凭空制造数据，破坏方差。'], hints: ['异常值一定是错误吗？', '先核实来源，再决定是否保留、修正或单独分析。'] },
        ],
      },
      {
        title: '探索性分析 EDA 与描述统计',
        minutes: 11,
        intro: '做任何建模前，先用统计量和图表了解数据：中心在哪里、波动多大、是否偏斜、有没有离群值。均值和中位数谁更合适，是这一节的关键直觉。',
        sections: [
          { heading: '中心与离散指标', bullets: ['**均值**：对所有值求平均，会被极端值拉走。', '**中位数**：排序后中间位置，对极端值稳健。', '**标准差 / 四分位距 IQR**：描述波动；标准差受极端值影响更大。'], paragraphs: ['数据明显偏斜或存在离群值时，报告中位数和 IQR 通常更可靠；同时披露均值被什么拉动的原因。'] },
          { heading: '图表选择', paragraphs: ['一维分布用直方图或箱线图；两个连续变量看散点图；类别对比用柱状图；时间趋势用折线图。图表不是装饰，而是帮你发现异常和假设。'] },
          { heading: '在上方实验里动手', paragraphs: ['选择“不加离群值”记下均值和中位数；再选择离群值 220 和 400，看均值被拉高多少、中位数几乎不动。把这个直觉带到真实报表：当有人只报“平均薪资”时，先问分布和极端值。'], code: 'import statistics\nvalues = [70, 72, 75, 78, 80, 82, 85, 220]\nprint("均值", round(statistics.mean(values), 1))\nprint("中位数", statistics.median(values))\nprint("标准差", round(statistics.pstdev(values), 1))', codeLabel: 'Python · 均值 / 中位数 / 标准差' },
        ],
        keyPoints: ['均值对极端值敏感，中位数更稳健；报告时要说明用哪个指标。', '描述波动用标准差 / IQR，并结合分布形状解读。', 'EDA 的目标是发现异常、偏斜和值得进一步验证的假设。'],
        quiz: [
          { q: '一组用户消费金额中有 1 个 10 万元的极端大额订单，其余都在 100–500 元。哪个指标更能代表典型用户？', options: ['平均数', '中位数', '最大值'], answer: 1, explain: '极端大额会把平均数显著拉高，中位数几乎不受影响，更能代表典型用户消费。', optionFeedback: ['平均数会被 10 万元订单拉高。', '', '最大值只反映极少数人，不能代表典型。'], hints: ['哪种指标排序后取中间位置？', '极端值对中位数影响很小。'] },
          { q: '想观察“学习时长”的分布形状并检查是否有离群值，最合适的图表是？', options: ['直方图或箱线图', '只有两类的饼图', '文字列表'], answer: 0, explain: '直方图展示分布与尾部，箱线图直接标出中位数、四分位数和离群点。', optionFeedback: ['', '饼图用于部分占比，不适合展示连续分布。', '文字列表难以直观看到分布形状。'], hints: ['要展示一维连续数据的分布。', '直方图和箱线图都适合看分布与离群值。'] },
        ],
      },
      {
        title: '特征工程与相关性',
        minutes: 10,
        intro: '模型能理解的是数值特征。把类别、时间、文本转成有意义的数值，并识别特征之间的相关性与泄漏，是提升模型与结论质量的关键。',
        sections: [
          { heading: '常见特征变换', bullets: ['**数值特征**：标准化（零均值单位方差）或对数变换处理长尾。', '**类别特征**：独热编码或分组聚合；注意高基数类别容易过拟合。', '**时间特征**：星期、是否节假日、距上次行为天数，常比原始时间戳更有用。'] },
          { heading: '相关不等于因果', paragraphs: ['两个变量一起变化可能只是共同受第三个变量影响：例如冰淇淋销量与溺水人数都随气温上升。做因果判断优先用随机对照实验；观察数据只能提出假设，并尽量控制混杂因素。'] },
          { heading: '警惕数据泄漏', paragraphs: ['如果某个特征在预测时点根本拿不到（如“退款后状态”用来预测是否会退款），它会制造虚高准确率。时间序列尤其要按时间切分。'], code: 'def pearson(xs, ys):\n    n = len(xs)\n    mx, my = sum(xs) / n, sum(ys) / n\n    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))\n    den = (sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys)) ** 0.5\n    return num / den if den else 0.0\nhours = [1, 2, 3, 4, 5, 6]\nscores = [52, 58, 61, 67, 72, 79]\nprint("相关系数 r =", round(pearson(hours, scores), 3))', codeLabel: 'Python · 皮尔逊相关系数' },
        ],
        keyPoints: ['特征工程把原始字段转成模型可用的数值；要在训练集上拟合变换再应用到验证集。', '相关系数衡量线性相关强度，不证明因果。', '只使用预测时点已知的特征，避免数据泄漏。'],
        quiz: [
          { q: '研究“学习时长”能否预测“成绩”，但想避免数据泄漏，哪个特征不能使用？', options: ['上周学习时长', '成绩公布后才填写的“是否获奖”', '入学前的基础测试分'], answer: 1, explain: '“是否获奖”是成绩出来之后才知道的结果，预测时点拿不到，使用它会泄漏信息。', optionFeedback: ['上周时长在预测时点是已知的。', '', '入学前基础测试发生在学习之前，可以使用。'], hints: ['问自己：在预测成绩的那一刻，这个信息已经存在了吗？', '成绩公布后的结果不能用来预测成绩。'] },
          { q: '冰淇淋销量与溺水人数呈强正相关，最合理的解释是？', options: ['冰淇淋导致溺水', '气温升高同时增加了两者', '溺水导致冰淇淋销量增加'], answer: 1, explain: '高温是共同混杂因素，让两者同时上升；相关本身不能说明因果方向。', optionFeedback: ['没有机制支持冰淇淋导致溺水，且顺序上也未必合理。', '', '因果方向不对，且同样没有机制。'], hints: ['有没有第三个变量同时影响这两件事？', '夏天天气热，买冰淇淋和游泳都变多。'] },
        ],
      },
      {
        title: '抽样、置信区间与 A/B 测试',
        minutes: 12,
        intro: '我们通常只能看一部分用户，却要对整体下结论。抽样决定结论能不能推广，置信区间和假设检验帮你判断实验差异是否只是随机波动。',
        sections: [
          { heading: '抽样偏差', paragraphs: ['只在 App 内弹窗调研，会漏掉卸载用户；只在工作日统计，会忽略周末行为。概率抽样要求总体中每个单位都有已知的被抽中机会；实际业务中要检查样本与总体在关键维度是否一致。'] },
          { heading: 'A/B 测试怎么读结果', paragraphs: ['把用户随机分成 A（对照）和 B（实验）两组，比较核心转化率。两比例 z 检验的原假设是“两组真实转化率相同”；p 值表示在假设无差异时，看到当前或更极端差异的概率。通常 p < 0.05 且置信区间不跨 0，才认为差异显著。'], code: 'import math\ndef z_test(n_a, c_a, n_b, c_b):\n    p_a, p_b = c_a / n_a, c_b / n_b\n    p = (c_a + c_b) / (n_a + n_b)\n    se = math.sqrt(p * (1 - p) * (1 / n_a + 1 / n_b))\n    z = (p_b - p_a) / se if se else 0\n    p_value = 2 * (1 - 0.5 * (1 + math.erf(abs(z) / math.sqrt(2))))\n    return p_a, p_b, z, p_value\nprint(z_test(1000, 100, 1000, 120))', codeLabel: 'Python · 两比例 z 检验' },
          { heading: '在上方实验里动手', paragraphs: ['将两组样本量从 100 调到 20，即使转化率仍差 2 个百分点，p 值也会大幅变大——样本太小难以分辨真实差异。再把 B 组提升调到 5%，观察 p 值与 95% 置信区间如何变化。'] },
        ],
        keyPoints: ['样本必须能代表目标总体，注意抽样偏差和幸存者偏差。', 'A/B 测试依靠随机分组把混杂因素平均掉。', 'p 值小且置信区间不跨 0 才说明差异难以用随机波动解释；不显著不等于两组完全没差异。'],
        quiz: [
          { q: 'A/B 测试结果 p = 0.03，这意味着什么？', options: ['B 组一定比 A 组好 3%', '若两组真实转化率相同，出现当前或更极端差异的概率约 3%，在 0.05 门槛下显著', '实验一定存在抽样偏差'], answer: 1, explain: 'p 值是在原假设（无差异）成立时观察到当前或更极端结果的概率；p=0.03 < 0.05 达到常用显著性门槛，但仍要结合效应量和置信区间。', optionFeedback: ['p 值不是提升幅度，3% 只是巧合数字。', '', 'p 值不直接证明存在偏差，只衡量随机波动解释力。'], hints: ['p 值描述的是“如果两组没差异，看到这么大差异的概率”。', '把它和显著性门槛 0.05 比较。'] },
          { q: '两组转化率差 2 个百分点，但样本量都很小导致 p = 0.4，正确结论是？', options: ['证明 B 组完全没有效果', '目前证据不足以排除随机波动，需要更大样本或更长实验周期', '修改数据直到显著'], answer: 1, explain: '不显著只表示现有数据不足以拒绝“无差异”，可能是样本量不足，不能断言没有效果，更不能修改数据。', optionFeedback: ['不显著不等于证明无效果，可能只是统计功效不足。', '', '修改数据违背实验伦理和统计原则。'], hints: ['不显著和“没有效果”是一回事吗？', '样本量不足时，真实差异也可能被随机噪声淹没。'] },
        ],
      },
      {
        title: '预测建模与基线',
        minutes: 10,
        intro: '数据科学里的模型不一定要复杂：先建立一个简单基线，确认它有多好、错在哪，再决定是否值得上更复杂的模型。',
        sections: [
          { heading: '先建基线', paragraphs: ['分类任务可以用“全部预测为多数类”“按最近同类样本投票”作为基线；回归任务可以用“全部预测为均值”或“沿用上期值”。如果复杂模型只比基线好 0.5%，先检查数据和指标，而不是急着换算法。'] },
          { heading: '划分数据与交叉验证', paragraphs: ['数据充足时用训练集训练、验证集调参、测试集最终评估。样本较少时可用 K 折交叉验证：把数据分成 K 份，轮流用其中 1 份验证、其余训练，最后取平均。'] },
          { heading: '用逻辑回归搭一个基线', paragraphs: ['下面用两个特征训练一个逻辑回归基线；实际项目中可以换成真实特征表，但流程相同：切分 → 训练 → 在验证集评估 → 记录基线分数。'], code: 'import numpy as np\nX = np.array([[1, 2], [2, 1], [1, 1], [3, 3], [4, 2], [3, 4]], dtype=float)\ny = np.array([0, 0, 0, 1, 1, 1])\nmu, sd = X[:4].mean(0), X[:4].std(0) + 1e-6\nXs = (X - mu) / sd\nw, b = np.zeros(2), 0.0\ndef sig(z): return 1 / (1 + np.exp(-z))\nfor _ in range(300):\n    p = sig(Xs @ w + b)\n    w -= 0.2 * (Xs.T @ (p - y) / len(y))\n    b -= 0.2 * np.mean(p - y)\nprint("训练准确率", np.mean((sig(Xs @ w + b) > 0.5) == y))', codeLabel: 'Python · 标准化 + 逻辑回归基线' },
        ],
        keyPoints: ['先建简单基线，用统一数据划分和指标比较。', '预处理参数只能在训练集上拟合，再用于验证 / 测试集。', '样本少时用交叉验证降低评估随机性。'],
        quiz: [
          { q: '在类别不平衡的流失预测中，基线模型把所有人都预测为“不流失”，准确率 90%。为什么不能只报准确率？', options: ['因为模型完全没找出流失用户，召回率为 0', '因为准确率不能用于任何模型', '因为基线模型太复杂'], answer: 0, explain: '全猜多数类准确率虽然高，但正类召回率为 0，对挽留流失用户毫无帮助，应同时看精确率、召回率和业务收益。', optionFeedback: ['', '准确率在类别平衡时仍有参考价值，问题在于只看它。', '全猜多数类是最简单的基线，并不复杂。'], hints: ['看看这个模型找出了几个真正流失的用户？', '全猜负类导致正类召回率为 0。'] },
          { q: '标准化时为什么要先用训练集的均值和标准差，再应用到测试集？', options: ['避免测试集信息泄漏到训练过程', '因为测试集不能做乘法', '因为这样可以让准确率达到 100%'], answer: 0, explain: '测试集应模拟未来未知数据；若用全量或测试集统计量做标准化，会把测试分布信息带入训练，造成泄漏。', optionFeedback: ['', '测试集当然可以做相同变换。', '标准化不能保证准确率满分。'], hints: ['测试集应该扮演“未来数据”的角色。', '用测试集均值/方差参与预处理会让评估偏乐观。'] },
        ],
      },
      {
        title: '数据故事、上线与监控',
        minutes: 9,
        intro: '分析结果只有变成行动才有价值。最后一步是把结论讲清楚、推动落地，并在上线后监控数据分布与效果是否发生漂移。',
        sections: [
          { heading: '把分析讲成数据故事', bullets: ['**先给结论**：一句话说清发现、影响和建议动作。', '**给出证据**：关键数字、对比基线与置信区间，避免堆砌术语。', '**说明局限**：样本范围、偏差、尚未验证的假设，让决策者知道边界。'] },
          { heading: '上线后的监控', paragraphs: ['模型上线后，用户行为、渠道结构、季节都会变化，导致数据漂移（covariate shift）或标签漂移。要持续监控：输入特征分布（如均值/比例/PSI）、预测分布、真实业务指标与模型准确率；设置阈值告警并保留回滚方案。'] },
          { heading: '一个简单的漂移预警', paragraphs: ['下面用均值变化比例做一个最小示例；真实系统会使用 PSI、KS 检验或专门监控平台。'], code: 'def mean_shift(old, new):\n    old_mean = sum(old) / len(old)\n    new_mean = sum(new) / len(new)\n    base = max(abs(old_mean), 1e-6)\n    return (new_mean - old_mean) / base\nbaseline = [10, 11, 9, 12, 10, 11]\ncurrent = [18, 19, 17, 20, 18, 19]\nshift = mean_shift(baseline, current)\nprint("均值相对变化：", round(shift * 100, 1), "%")\nif abs(shift) > 0.25:\n    print("触发漂移告警：检查渠道或口径是否变化")\nprint("建议：先核对数据口径，再决定是否重训模型")', codeLabel: 'Python · 简单均值漂移监控' },
        ],
        keyPoints: ['数据故事先给结论与建议，再用证据和局限支撑。', '上线后要监控特征分布、预测分布和真实业务指标。', '发现漂移先查口径与数据管道，再考虑重训并保留回滚。'],
        quiz: [
          { q: '向业务方汇报分析结果时，较好的开头是？', options: ['先列出所有 SQL 查询语句', '先给核心结论、影响与建议动作，再给证据', '先讲模型用了多少层网络'], answer: 1, explain: '业务决策者最关心结论和行动；细节与证据放在后面支撑，减少沟通成本。', optionFeedback: ['SQL 细节属于附录，不应作为开头。', '', '模型结构细节与业务决策无直接关系。'], hints: ['听众最想先知道什么？', '结论和建议优先，细节在后。'] },
          { q: '模型上线半年后特征均值大幅变化且预测准确率下降，最先应该做什么？', options: ['立刻删除模型并停止业务', '检查数据口径、埋点与分布漂移，评估是否需要重训或回滚', '忽略它，因为模型已经上线'], answer: 1, explain: '先定位是数据管道/口径变化还是真实分布漂移，再决定修复、重训或回滚，避免盲目操作。', optionFeedback: ['直接停止业务过于激进，应先排查原因。', '', '忽略会导致决策持续失真。'], hints: ['先区分“数据坏了”还是“世界变了”。', '检查口径与漂移，再决定重训或回滚。'] },
        ],
      },
    ],
  },

  {"id":"ml-advanced","title":"机器学习进阶：评估、调参与集成","subtitle":"7 节进阶课：偏差方差、交叉验证、树模型与集成学习，把模型做得更稳更可信","level":"进阶","tag":"机器学习","minutes":84,"summary":"面向已学完机器学习基础的同学：从偏差方差与学习曲线出发，掌握交叉验证与调参、正则化、决策树与剪枝、Bagging/随机森林、Boosting/GBDT，最后讨论模型解释与公平性。每节配代码、要点与带误解反馈的自测。","graph":{"nodes":[{"id":"ma1","name":"偏差与方差","desc":"欠拟合与过拟合的来源，用学习曲线诊断。","lesson":0,"row":0},{"id":"ma2","name":"交叉验证与调参","desc":"K 折交叉验证、网格搜索与随机搜索。","lesson":1,"row":1},{"id":"ma3","name":"正则化与特征选择","desc":"L1/L2 正则、弹性网与特征筛选。","lesson":2,"row":2},{"id":"ma4","name":"决策树与剪枝","desc":"信息增益、基尼指数与预剪枝/后剪枝。","lesson":3,"row":0},{"id":"ma5","name":"Bagging 与随机森林","desc":"自助采样降低方差，随机特征提升多样性。","lesson":4,"row":1},{"id":"ma6","name":"Boosting 与 GBDT","desc":"串行纠错，拟合残差/负梯度。","lesson":5,"row":2},{"id":"ma7","name":"模型解释与公平性","desc":"特征重要性、SHAP 思路与偏差审计。","lesson":6,"row":0}],"edges":[["ma1","ma2"],["ma2","ma3"],["ma3","ma4"],["ma4","ma5"],["ma5","ma6"],["ma6","ma7"]]},"lessons":[{"title":"偏差与方差：模型为什么学不好","minutes":10,"intro":"模型误差可以拆成偏差、方差和不可约噪声。先学会用学习曲线判断该加数据、加特征还是换模型。","sections":[{"heading":"偏差 vs 方差","bullets":["**高偏差**：模型太简单，训练集和验证集误差都高，属于欠拟合。","**高方差**：模型太复杂，训练误差低、验证误差高，属于过拟合。","**不可约噪声**：数据本身随机性，任何模型都无法消除。"]},{"heading":"用学习曲线诊断","paragraphs":["横轴是训练样本量，纵轴是误差。训练误差与验证误差都高且接近，说明高偏差；训练误差低而验证误差高、两者差距大，说明高方差。","先诊断再行动：高偏差优先增加模型容量或特征；高方差优先增加数据、正则化或集成。"]},{"heading":"可运行例子：训练集/验证集差距","paragraphs":["用同一模型在训练集和验证集上的误差比值判断过拟合程度。"],"code":"train_err, val_err = 0.05, 0.18\nprint(\"差距:\", round(val_err - train_err, 3))\nprint(\"判断:\", \"高方差\" if val_err - train_err > 0.08 else \"可接受\")","codeLabel":"Python · 误差差距"}],"keyPoints":["偏差是模型假设太简单，方差是模型对训练样本过度敏感。","学习曲线可以区分欠拟合与过拟合。","训练误差低、验证误差高且差距大，优先降方差。"],"quiz":[{"q":"训练误差 0.02、验证误差 0.25，最可能的诊断是？","options":["高偏差","高方差","数据泄漏"],"answer":1,"explain":"训练与验证差距很大，模型对训练数据过度拟合。","optionFeedback":["高偏差通常两者都高。","","差距大是高方差的典型特征。"],"hints":["比较训练误差与验证误差差距。","训练集表现远好于验证集说明什么？"]},{"q":"模型在训练集和验证集误差都高且接近，优先采取什么措施？","options":["收集更多数据","增加模型容量或特征","降低正则化"],"answer":1,"explain":"两者都高属于高偏差，增加数据帮助有限，应提升模型表达能力。","optionFeedback":["高偏差时加数据收益很小。","","降低正则化会让模型更不稳定。"],"hints":["两者都高说明欠拟合。","欠拟合该往哪个方向调整模型容量？"]}]},{"title":"交叉验证与超参数调优","minutes":10,"intro":"不要用测试集调参。用 K 折交叉验证评估稳定性，再用网格/随机搜索选择超参数。","sections":[{"heading":"为什么需要交叉验证","paragraphs":["单次训练/验证划分受随机性影响大。K 折交叉验证把数据分成 K 份，轮流取一份验证、其余训练，最后取平均与标准差。","类别不平衡时应使用分层 K 折（StratifiedKFold），保证每折类别比例接近。"]},{"heading":"网格搜索与随机搜索","bullets":["**网格搜索**：在小范围离散网格上穷举，稳定但组合数增长快。","**随机搜索**：从分布中采样固定次数，高维空间通常更高效。","**嵌套交叉验证**：外层评估泛化、内层选参，避免调参泄漏评估集。"]},{"heading":"可运行例子：折间均值与波动","paragraphs":["先按索引轮转分折，再求平均验证误差。"],"code":"import numpy as np\nscores = np.array([0.82, 0.85, 0.80, 0.87, 0.84])\nprint(\"均值\", round(scores.mean(), 3), \"标准差\", round(scores.std(), 3))","codeLabel":"Python · 折间均值与波动"}],"keyPoints":["测试集只能用于最终评估，不能用于调参。","分层 K 折能保持类别比例接近总体。","嵌套交叉验证把调参与评估分开。"],"quiz":[{"q":"为什么不能直接用测试集反复调参？","options":["测试集太小","会造成评估信息泄漏，泛化估计偏乐观","交叉验证太慢"],"answer":1,"explain":"反复根据测试集改模型，等于把测试集信息引入训练过程。","optionFeedback":["大小不是核心理由。","","交叉验证慢不是不能用的原因。"],"hints":["调参需要独立的验证数据。","测试集的作用是什么？"]},{"q":"类别严重不平衡时，优先选择哪种交叉验证？","options":["普通 K 折","分层 K 折","留一法"],"answer":1,"explain":"分层 K 折让每折类别比例与总体接近，评估更稳定。","optionFeedback":["普通 K 折可能某折极少见类别。","","留一法计算昂贵且不解决分层问题。"],"hints":["看每折的类别分布。","怎样让每折正负样本比例接近？"]}]},{"title":"正则化与特征选择","minutes":10,"intro":"给模型加约束，减少对训练数据噪声的依赖；同时剔除无关特征，提升泛化与可解释性。","sections":[{"heading":"L1 与 L2 正则","bullets":["**L2（Ridge）**：惩罚权重平方和，让权重整体变小但通常不为 0。","**L1（Lasso）**：惩罚权重绝对值，容易产生稀疏解，可用于特征选择。","**弹性网**：结合 L1 与 L2，兼顾稀疏与稳定性。"]},{"heading":"特征选择方法","paragraphs":["过滤式用统计指标（相关系数、互信息）排序；包裹式用模型表现搜索子集；嵌入式如 L1 在训练中自动稀疏。","特征选择必须只在训练折内完成，否则验证指标会被泄漏抬高。"]},{"heading":"可运行例子：L2 正则目标","paragraphs":["在损失后加上 λ 乘以权重平方和，λ 越大惩罚越强。"],"code":"w = 3.0\nloss = 1.2\nlam = 0.1\nprint(\"总目标:\", loss + lam * w * w)","codeLabel":"Python · L2 目标"}],"keyPoints":["L1 倾向稀疏，可用于特征选择；L2 让权重平滑变小。","特征选择要放在训练折内部完成，避免泄漏。","正则化强度不是越大越好，需要用验证集选择。"],"quiz":[{"q":"希望模型自动筛选出少量重要特征，优先使用哪种正则？","options":["L2","L1","Dropout"],"answer":1,"explain":"L1 惩罚绝对值，能产生稀疏权重。","optionFeedback":["L2 通常让权重变小但不为 0。","","Dropout 用于神经网络，不是特征稀疏。"],"hints":["哪种正则会得到稀疏解？","看惩罚项是绝对值还是平方。"]},{"q":"在交叉验证中做特征选择，正确做法是？","options":["用全量数据先选特征，再交叉验证","在每一折训练集中单独做特征选择","只在测试集上选特征"],"answer":1,"explain":"用全量数据选特征会把验证/测试信息泄漏进训练。","optionFeedback":["这会泄漏验证折信息。","","测试集不能参与任何训练或选特征决策。"],"hints":["先问自己：选特征时有没有看到验证数据？","把流程放进每一折内部。"]}]},{"title":"决策树与剪枝","minutes":10,"intro":"决策树通过递归划分特征空间做预测，可解释强但容易过拟合，需要剪枝与限制深度。","sections":[{"heading":"划分准则","bullets":["**信息增益**：用信息熵下降衡量划分纯度（ID3）。","**增益率**：修正信息增益对多取值特征的偏好（C4.5）。","**基尼指数**：衡量随机抽两个样本类别不一致的概率（CART）。"]},{"heading":"过拟合与剪枝","paragraphs":["完全生长的树可能把训练集每个样本都分对，但叶子噪声记忆严重。预剪枝限制最大深度、最小叶样本数；后剪枝先长树再自底向上验证是否需要合并。","树对特征尺度不敏感，但单棵树方差较大，适合作为集成学习的基学习器。"]},{"heading":"可运行例子：基尼指数","paragraphs":["二分类节点正负样本各一半时基尼指数最大 0.5；纯节点为 0。"],"code":"p = 0.5\ngini = 1 - p*p - (1-p)*(1-p)\nprint(\"基尼指数:\", gini)","codeLabel":"Python · 基尼指数"}],"keyPoints":["决策树用递归划分逼近目标，单棵树容易过拟合。","预剪枝靠限制深度/叶样本，后剪枝靠验证集合并子树。","树模型对特征尺度不敏感，但方差大。"],"quiz":[{"q":"单棵未剪枝决策树最容易出现什么问题？","options":["高偏差","高方差","无法处理分类任务"],"answer":1,"explain":"树太深会记住训练集噪声，方差大。","optionFeedback":["树足够深时拟合能力很强，通常不是高偏差。","","决策树可以直接做分类。"],"hints":["深度不限的树对训练数据什么态度？","训练集分得很纯是否代表泛化好？"]},{"q":"关于决策树的说法哪项正确？","options":["必须先把特征标准化到 0-1","对特征单调变换不敏感，通常不需要标准化","只能处理线性关系"],"answer":1,"explain":"树按阈值划分，不依赖特征尺度大小。","optionFeedback":["树的分裂点会随特征缩放相应缩放，因此不必标准化。","","树可以拟合非线性关系。"],"hints":["树是如何划分特征的？","划分阈值是否依赖特征的量纲？"]}]},{"title":"Bagging 与随机森林","minutes":10,"intro":"单棵树方差大，训练多棵不同的树再平均/投票，可以显著降低方差。","sections":[{"heading":"Bagging 原理","paragraphs":["Bootstrap 自助采样：从训练集有放回抽 N 个样本训练一个基学习器。重复 M 次得到 M 个模型，通过投票或平均聚合。","每个基学习器单独方差大，但彼此不完全相关，平均后方差下降。"]},{"heading":"随机森林的两个随机性","bullets":["**样本随机**：每棵树用自助采样数据。","**特征随机**：每个节点只在随机子集特征里选最优划分。","**袋外误差 OOB**：未被某棵树抽到的样本可作为免费验证集。"]},{"heading":"可运行例子：多数投票","paragraphs":["分类任务用多数投票，回归任务取均值。"],"code":"votes = [1, 1, 0, 1, 0]\nprint(\"预测类别:\", 1 if sum(votes) > len(votes)/2 else 0)","codeLabel":"Python · 投票聚合"}],"keyPoints":["Bagging 用自助采样构造多模型，降低方差。","随机森林在节点分裂时随机选特征子集，进一步去相关。","OOB 样本可估计泛化误差，无需额外验证集。"],"quiz":[{"q":"随机森林相比单棵决策树最大的优势是？","options":["偏差更低","方差更低且泛化更稳","完全不需要调参"],"answer":1,"explain":"多棵去相关的树平均后方差下降，泛化更稳。","optionFeedback":["单棵深树偏差通常已经很低。","","森林仍需调树数、深度、特征采样比例。"],"hints":["聚合很多棵树的预测会改变什么？","平均能降低方差还是偏差？"]},{"q":"关于 OOB 样本，哪项正确？","options":["是训练时被重复抽中的样本","是某棵树未被自助采样抽到的样本，可用作验证","必须单独划分出来才能得到"],"answer":1,"explain":"每轮自助采样约 36.8% 样本没被抽中，可作为该树的袋外验证。","optionFeedback":["被重复抽中的是 in-bag 样本。","","OOB 是自助采样自然产生的。"],"hints":["bootstrap 有放回抽样会漏掉多少样本？","没被抽到的样本能做什么？"]}]},{"title":"Boosting 与 GBDT","minutes":10,"intro":"Boosting 串行训练一系列弱学习器，每一轮重点关注前面模型做错的部分。","sections":[{"heading":"AdaBoost 与梯度提升","paragraphs":["AdaBoost 提高错分样本权重；GBDT 把新树拟合到当前模型损失的负梯度（残差），逐步逼近目标。","学习率（shrinkage）越小，需要的树越多但通常泛化更稳；树深度常取 3-6 防止过拟合。"]},{"heading":"XGBoost / LightGBM 的工程改进","bullets":["**二阶近似**：用一阶与二阶梯度（海森）确定叶节点权重。","**正则项**：对叶节点数量与权重做惩罚。","**直方图/列采样**：LightGBM 用直方图分桶与按叶生长加速训练。"]},{"heading":"可运行例子：一轮残差更新","paragraphs":["真实值 y，当前预测 y_hat，下一棵树拟合残差 y-y_hat。"],"code":"y, y_hat, lr = 10.0, 6.0, 0.5\nresidual = y - y_hat\ny_hat_new = y_hat + lr * residual\nprint(round(y_hat_new, 2))","codeLabel":"Python · 一轮残差更新"}],"keyPoints":["Boosting 串行纠错，基学习器通常是弱学习器。","GBDT 每轮拟合损失负梯度；学习率控制每棵树贡献。","XGBoost/LightGBM 通过正则、二阶梯度与直方图提升效果与效率。"],"quiz":[{"q":"GBDT 中每一棵新树主要拟合什么？","options":["原始标签","当前模型损失的负梯度/残差","随机噪声"],"answer":1,"explain":"GBDT 用新树拟合负梯度，加上后使损失下降。","optionFeedback":["原始标签会让每棵树重复学习，而不是逐步纠错。","","拟合噪声会过拟合。"],"hints":["思考“前面模型还没做对的部分”。","梯度提升的“梯度”指什么方向？"]},{"q":"GBDT 中学习率（shrinkage）取得很小，通常会怎样？","options":["每棵树贡献变小，需要更多树，泛化往往更稳","训练一定更快","模型变成随机森林"],"answer":1,"explain":"小学习率缩小每棵树增量，需要更多轮但通常更稳。","optionFeedback":["贡献变小意味着单轮进步小，训练会更慢。","","GBDT 仍是串行 boosting，不会变成 bagging。"],"hints":["学习率乘在什么上面？","每棵树贡献变小后需要更多还是更少树？"]}]},{"title":"模型解释与公平性","minutes":10,"intro":"模型上线前要能解释“为什么这样预测”，并检查是否对某些群体存在系统性偏差。","sections":[{"heading":"可解释性工具","bullets":["**特征重要性**：树模型的不纯度下降或置换重要性。","**部分依赖图 PDP**：固定某特征取值观察预测变化。","**SHAP 思路**：用合作博弈的 Shapley 值把预测归因到各特征。"]},{"heading":"偏差审计","paragraphs":["按性别、地区等敏感属性分组比较准确率、召回率与误判成本。如果某群体系统性被低估，需要检查数据采样偏差、代理特征或标签偏差。","公平性没有单一指标：均等化赔率、均等机会、校准等定义可能互相冲突，要结合业务场景选择并记录取舍。"]},{"heading":"可运行例子：分组召回率","paragraphs":["比较两个群体的召回率差距，是偏差审计的第一步。"],"code":"recall_a, recall_b = 0.91, 0.72\nprint(\"召回率差距:\", round(recall_a - recall_b, 2))","codeLabel":"Python · 分组指标"}],"keyPoints":["解释模型有助于发现数据泄漏、伪相关与不合理依赖。","SHAP 把预测分解为各特征的贡献。","公平性需要分组指标审计，并按业务取舍指标。"],"quiz":[{"q":"上线前按群体分别计算召回率，主要目的是？","options":["提升训练速度","发现模型是否对某些群体系统性不公平","增加模型参数量"],"answer":1,"explain":"分组指标能暴露整体平均掩盖的群体差异。","optionFeedback":["这与训练速度无关。","","这不是参数问题。"],"hints":["整体准确率相似时，不同群体表现会一样吗？","分组看指标能发现什么？"]},{"q":"关于模型公平性哪项正确？","options":["只要整体准确率高就没有公平性问题","不同公平性指标可能冲突，需要结合场景选择并记录","公平性只和算法有关，与数据无关"],"answer":1,"explain":"公平性定义多样且常冲突，数据偏差同样关键。","optionFeedback":["整体指标可能掩盖少数群体的低表现。","","训练数据中的历史偏差会传给模型。"],"hints":["平均指标能代表每个群体吗？","公平性只取决于模型吗？"]}]}]},
  {"id":"dl-engineering","title":"深度学习工程实践：从训练到部署","subtitle":"7 节工程课：训练循环、调试、混合精度、压缩量化、推理服务与 MLOps 复现","level":"进阶","tag":"深度学习","minutes":88,"summary":"面向准备把模型真正跑起来的同学：从项目结构与数据版本讲起，覆盖训练循环与混合精度、梯度异常调试、过拟合与数据增强、剪枝量化、推理服务监控和实验复现。内容以 2D 流程图、代码片段与检查清单为主，不强行堆 3D。","graph":{"nodes":[{"id":"de1","name":"项目结构与数据版本","desc":"配置、数据、模型、训练脚本分层，实验可复现。","lesson":0,"row":0},{"id":"de2","name":"训练循环与混合精度","desc":"数据加载、前向反向、优化器更新与 AMP。","lesson":1,"row":1},{"id":"de3","name":"梯度问题调试","desc":"梯度消失/爆炸、NaN 定位与梯度裁剪。","lesson":2,"row":2},{"id":"de4","name":"正则化与数据增强","desc":"Dropout、权重衰减、早停与增强策略。","lesson":3,"row":3},{"id":"de5","name":"剪枝与量化","desc":"结构化剪枝、训练后量化与量化感知训练。","lesson":4,"row":4},{"id":"de6","name":"推理服务与监控","desc":"批处理、延迟/吞吐、模型版本与漂移监控。","lesson":5,"row":5},{"id":"de7","name":"MLOps 与复现","desc":"实验追踪、种子、环境锁定与持续训练。","lesson":6,"row":6}],"edges":[["de1","de2"],["de2","de3"],["de3","de4"],["de4","de5"],["de5","de6"],["de6","de7"]]},"lessons":[{"title":"项目结构与数据版本","minutes":10,"intro":"能复现的训练项目，从第一天就把配置、数据、模型、训练与评估分开。","sections":[{"heading":"推荐目录结构","bullets":["**configs/**：超参数与实验配置，不把 magic number 散落在代码里。","**data/**：原始数据只读，处理后数据带版本/哈希。","**src/**：数据加载、模型、训练、评估、推理各自模块。","**experiments/**：每次运行的配置、指标、日志与检查点。"]},{"heading":"数据版本与防泄漏","paragraphs":["记录数据快照 ID 或哈希，确保同一实验可追溯。划分训练/验证/测试后，归一化统计量只能用训练集计算，再应用到验证和测试集。"]}],"keyPoints":["配置外置，训练脚本只读配置。","数据与代码都要能定位到版本。","预处理统计量只能在训练集上拟合。"],"quiz":[{"q":"特征标准化时均值方差应该在哪部分数据上计算？","options":["全量数据","仅训练集","测试集"],"answer":1,"explain":"用全量数据计算会把验证/测试分布信息泄漏进训练。","optionFeedback":["全量包含验证测试，造成泄漏。","","测试集不能参与训练准备。"],"hints":["预处理也属于训练流程的一部分。","哪部分数据允许被模型看到？"]},{"q":"下列哪项最有助于实验复现？","options":["每次手动改超参数","把配置写入版本控制并记录随机种子","只在本地 Jupyter 运行"],"answer":1,"explain":"配置、种子和代码版本一起记录才能复现。","optionFeedback":["手改参数无法追溯。","","本地笔记本难以复现和审计。"],"hints":["复现需要知道哪些信息？","随机性如何固定？"]}]},{"title":"训练循环与混合精度","minutes":10,"intro":"标准训练循环包含数据加载、前向、损失、反向、优化器更新与验证；混合精度可显著降显存提速。","sections":[{"heading":"一个最小训练循环","paragraphs":["每个 epoch 遍历 DataLoader；每个 step 清零梯度、前向计算、反向传播、更新参数；定期在验证集评估。"],"code":"for epoch in range(epochs):\n    model.train()\n    for x, y in train_loader:\n        optimizer.zero_grad()\n        loss = loss_fn(model(x), y)\n        loss.backward()\n        optimizer.step()\n    model.eval()\n    # 在 val_loader 上 torch.no_grad() 评估","codeLabel":"PyTorch · 训练循环骨架"},{"heading":"混合精度与梯度累积","bullets":["**AMP**：前向用 fp16/bf16，关键累加与损失缩放用 fp32。","**GradScaler**：fp16 动态损失缩放，避免梯度下溢。","**梯度累积**：小显存下累积多个 step 再更新，等效增大 batch。"]}],"keyPoints":["每个 step 必须先清零梯度再反向传播。","混合精度降低显存并利用 Tensor Core，需要 loss scaling。","验证时切换 eval 与 no_grad。"],"quiz":[{"q":"训练循环中 optimizer.zero_grad() 的作用是？","options":["重置模型权重","清空上一步累积的梯度","清零学习率"],"answer":1,"explain":"PyTorch 默认梯度会累加，每步更新前需清零。","optionFeedback":["zero_grad 不会改权重。","","学习率大小与梯度清零不是同一件事。"],"hints":["如果不清零梯度会怎样？","梯度默认是覆盖还是累加？"]},{"q":"使用 fp16 混合精度时通常需要什么来避免梯度下溢？","options":["更大的学习率","损失缩放（GradScaler）","删除激活函数"],"answer":1,"explain":"fp16 表示范围小，动态损失缩放可防止小梯度变成 0。","optionFeedback":["学习率与数值下溢不是同一问题。","","激活函数与梯度缩放无关。"],"hints":["fp16 数值范围比 fp32 大还是小？","怎样把小梯度放大到可表示范围？"]}]},{"title":"梯度异常与训练调试","minutes":10,"intro":"Loss 不降、出现 NaN 或梯度爆炸时，要按数据、模型、损失、优化器顺序定位。","sections":[{"heading":"常见症状与原因","bullets":["**Loss=NaN**：学习率过大、log(0)、除以 0、数据含 NaN。","**Loss 不降**：学习率太小、标签错位、数据未归一化、梯度被断开。","**梯度爆炸**：深层网络或 RNN，梯度过大导致参数飞掉。"]},{"heading":"调试工具","paragraphs":["打印每个参数的梯度范数，定位第一个出现 NaN 的层；使用 `torch.nn.utils.clip_grad_norm_` 裁剪梯度；先用一个极小 batch 过拟合测试，确认模型和损失实现正确。","过拟合一个小样本是排查训练代码 bug 的黄金测试：如果连 10 条样本都学不会，通常不是数据量问题。"]}],"keyPoints":["NaN 优先查学习率、log(0) 与输入数据。","梯度裁剪防止梯度爆炸。","先用小 batch 过拟合验证训练链路是否正确。"],"quiz":[{"q":"训练一开始 Loss 就变成 NaN，最不该优先怀疑什么？","options":["学习率过大","模型参数量不够大","输入里存在 NaN"],"answer":1,"explain":"参数量小通常导致欠拟合，不会直接产生 NaN。","optionFeedback":["学习率过大会让数值爆炸。","","输入 NaN 会传播到损失。"],"hints":["NaN 是数值问题还是容量问题？","小模型会更容易还是更不容易产生 NaN？"]},{"q":"想快速验证模型和损失函数写得对不对，最有效的方法是？","options":["先训练 100 个 epoch 看结果","取少量样本尝试过拟合，若学不会排查代码","直接换更复杂模型"],"answer":1,"explain":"小样本都过拟合不了说明训练链路有 bug。","optionFeedback":["长时间训练会掩盖问题、浪费时间。","","换模型不能修复错误的数据/损失实现。"],"hints":["如果代码正确，模型应该能记住很小一批数据吗？","用什么规模的测试最省时间？"]}]},{"title":"过拟合与数据增强","minutes":10,"intro":"工程上过拟合先看数据量和评估集，再用正则化与增强，而不是盲目加层。","sections":[{"heading":"正则化手段","bullets":["**权重衰减**：L2 惩罚，限制权重大小。","**Dropout**：训练随机丢弃神经元，推理关闭。","**早停**：验证指标连续若干轮不提升就停止。","**标签平滑**：缓解过度自信，改善校准。"]},{"heading":"数据增强要匹配任务","paragraphs":["图像分类常用随机裁剪、翻转、颜色抖动；文本常用同义替换、回译、随机删除；时序数据慎用会破坏时间顺序的变换。","增强只作用于训练集，验证集只能做确定性预处理。"]}],"keyPoints":["先确认过拟合再选正则手段。","数据增强策略要符合任务不变性。","验证集不做随机增强。"],"quiz":[{"q":"关于 Dropout，哪项正确？","options":["训练和推理都随机丢弃神经元","训练时随机丢弃，推理时关闭","只在推理时丢弃"],"answer":1,"explain":"Dropout 是一种训练正则，推理时使用完整网络（缩放后）。","optionFeedback":["推理时随机丢弃会让预测不稳定。","","顺序相反：训练时丢弃，推理时关闭。"],"hints":["Dropout 想让模型学到什么？","预测时需要确定性吗？"]},{"q":"图像分类中验证集应该使用随机裁剪和翻转吗？","options":["应该，越多随机越准","不应该，验证集做确定性预处理以保证评估可复现","必须和训练完全一样包括随机"],"answer":1,"explain":"验证用于稳定比较，随机增强会引入评估噪声。","optionFeedback":["随机增强会让每次评估结果波动。","","训练增强与验证预处理职责不同。"],"hints":["验证指标需要可比较吗？","随机增强会带来什么？"]}]},{"title":"模型剪枝与量化","minutes":10,"intro":"把模型变小变快，要同时看精度、延迟与硬件支持，必须做基准测试。","sections":[{"heading":"剪枝","bullets":["**非结构化剪枝**：按权重绝对值置零，稀疏但通用硬件不一定加速。","**结构化剪枝**：删除整个通道/头，能直接减少计算量。","**迭代剪枝+微调**：逐步提高稀疏度并微调恢复精度。"]},{"heading":"量化","paragraphs":["训练后量化（PTQ）把 fp32 权重/激活映射到 int8，需要校准数据估计范围；量化感知训练（QAT）在训练中模拟量化误差。","导出 ONNX / TensorRT 后必须检查算子兼容与数值误差，并在目标设备上测延迟。"]}],"keyPoints":["非结构化剪枝不一定在通用硬件上加速，结构化剪枝更实用。","PTQ 需要校准数据，可能损失精度；QAT 可缓解。","压缩后必须在目标硬件上重新测精度与延迟。"],"quiz":[{"q":"想真正减少卷积层计算量并在通用 GPU 上提速，优先哪种剪枝？","options":["随机置零单个权重","结构化剪枝（整通道/滤波器）","只减小学习率"],"answer":1,"explain":"整通道删除可直接减少矩阵/卷积计算，非结构化稀疏依赖特殊硬件。","optionFeedback":["单个权重置零对密集计算影响有限。","","学习率与模型结构无关。"],"hints":["通用硬件加速需要什么形状的稀疏？","删除整个通道会改变计算图吗？"]},{"q":"训练后量化（PTQ）通常需要什么？","options":["大量标注数据重新训练","一小批校准数据估计激活范围","增加模型层数"],"answer":1,"explain":"PTQ 用校准数据确定量化尺度，不需要完整重训。","optionFeedback":["PTQ 的优点是无需完整重训。","","层数与量化无关。"],"hints":["PTQ 是训练后还是训练中？","量化范围从哪里估计？"]}]},{"title":"推理服务与监控","minutes":10,"intro":"上线不是终点：要管理模型版本、控制延迟与吞吐，并监控数据漂移与业务指标。","sections":[{"heading":"推理服务基础","bullets":["**批处理（batching）**：合并请求提升吞吐，但增加等待延迟。","**模型版本**：每个版本有唯一 ID，可灰度与快速回滚。","**健康检查**：/health 返回服务与模型版本。"]},{"heading":"监控什么","paragraphs":["技术指标：QPS、P50/P95/P99 延迟、错误率、GPU 利用率与显存。业务指标：准确率/点击率/转化率。数据指标：输入特征分布漂移、缺失率。","当线上分布与训练分布差异变大时，需要触发再训练或人工复核。"]}],"keyPoints":["批处理可提升吞吐但会增加延迟。","模型服务必须可版本化与可回滚。","监控技术、业务与数据漂移三类指标。"],"quiz":[{"q":"增大推理批处理大小通常会带来什么权衡？","options":["吞吐上升、单请求等待延迟可能增加","吞吐下降、延迟下降","两者都下降"],"answer":1,"explain":"合并请求提高 GPU 利用率，但请求要等待凑批。","optionFeedback":["批处理通常提高吞吐，不会让它下降。","","延迟通常不会同时下降。"],"hints":["批处理对 GPU 利用率有什么影响？","单个请求需要等待吗？"]},{"q":"线上输入特征分布逐渐偏离训练数据分布，这属于？","options":["数据漂移","梯度爆炸","过拟合"],"answer":0,"explain":"输入分布变化称为数据漂移（data drift）。","optionFeedback":["","梯度爆炸是训练期问题，不是输入分布变化。","过拟合是训练/验证差距问题，不是输入分布变化。"],"hints":["是输入分布变了还是参数更新异常？","监控输入统计量能发现什么？"]}]},{"title":"MLOps 与实验复现","minutes":10,"intro":"把实验、数据、模型和部署串成可重复的流水线，让每次改进都可比较、可回滚。","sections":[{"heading":"实验追踪","paragraphs":["记录每次实验的配置、代码 commit、数据版本、随机种子、指标曲线和模型检查点。比较实验时固定其余变量，只改变一个因素。","常见工具包括 MLflow、Weights & Biases 等；小团队也可以先用结构化目录与 CSV 日志。"]},{"heading":"持续训练检查清单","bullets":["**数据校验**：schema、缺失率、异常值。","**自动评估门禁**：新模型在保留测试集不低于基线才允许发布。","**模型注册与回滚**：生产模型有版本号与一键回退。","**A/B 或影子流量**：上线前小流量验证。"]}],"keyPoints":["记录配置、代码、数据版本与种子才能复现实验。","持续训练要有数据校验与评估门禁。","新模型需可灰度与一键回滚。"],"quiz":[{"q":"比较两个实验时最合理的做法是？","options":["同时改学习率、数据和模型结构","固定其他条件，每次只改变一个因素","只看最后准确率不看配置"],"answer":1,"explain":"控制变量才能判断改进来自哪里。","optionFeedback":["同时改多个因素无法归因。","","不看配置无法复现和解释差异。"],"hints":["归因需要控制什么？","一次改几个变量才清楚？"]},{"q":"模型上线前的自动评估门禁应该做什么？","options":["新模型只要训练 loss 更低就发布","在独立测试集上不低于基线并通过校验才发布","跳过测试直接全量上线"],"answer":1,"explain":"训练 loss 低不代表泛化好，必须在独立测试集与基线比较。","optionFeedback":["训练 loss 会过拟合，不能直接代表线上效果。","","全量上线风险过高，应先灰度。"],"hints":["用哪个数据集做发布判断？","训练损失能代表新数据表现吗？"]}]}]}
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
