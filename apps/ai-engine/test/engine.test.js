import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { loadConfig, normalizeBaseUrl, isLoopbackHost } from '../src/config.js';
import { normalizeMessage, normalizeContext, normalizeHistory, buildMessages, MAX_CONTEXT_CHARS } from '../src/context.js';
import { mockReply, extractFacts } from '../src/mock.js';
import { streamModel } from '../src/model.js';
import { startServer, ENGINE_VERSION } from '../src/server.js';

const STUDENT_CONTEXT = `# 学生学情数据
## 老师提醒（未读）
- 老师提醒（2026 秋季 Python 1 班）：王五同学，今晚先补「用循环打印九九乘法表」，有困难随时来办公室找我。（12月25日 01:30）
- 老师提醒（2026 秋季 Python 1 班）：上周的循环练习记得订正一下。（12月24日 23:30）
## 待交作业
- 用循环打印九九乘法表（截止 12月30日 23:59，未提交）

## 最近成绩
- Python 循环与函数简答测验：尚未参加`;

const TEACHER_CONTEXT = `# 教师班级学情数据
## 班级概览
- 2026 秋季 Python 1 班：共 3 名学员，任务点平均完成率 62%
## 需要关注的学员
- 王五（需要关注）：任务点还差 6 个，作业未提交 2 项
- 李四（重点关注）：签到出勤不足`;

test('配置：默认回环监听、演示模式与真实模型配置', () => {
  const c = loadConfig({ AI_MOCK: '1' });
  assert.equal(c.host, '127.0.0.1');
  assert.equal(c.port, 3001);
  assert.equal(c.mock, true);
  assert.equal(c.configured, true);
  assert.equal(c.model, 'mock-model');
  assert.equal(isLoopbackHost(c.host), true);

  const real = loadConfig({ AI_BASE_URL: 'https://example.com/v1/', AI_API_KEY: 'test-key', AI_MODEL: 'demo-model' });
  assert.equal(real.mock, false);
  assert.equal(real.configured, true);
  assert.equal(real.baseUrl, 'https://example.com/v1/chat/completions');

  const missing = loadConfig({});
  assert.equal(missing.configured, false);
  assert.equal(normalizeBaseUrl('https://example.com/v1/chat/completions'), 'https://example.com/v1/chat/completions');
  assert.equal(normalizeBaseUrl(''), 'https://ark.cn-beijing.volces.com/api/v3/chat/completions');
});

test('输入规整：非法消息报错、上下文截断、历史过滤', () => {
  assert.throws(() => normalizeMessage(''), /请输入问题/);
  assert.throws(() => normalizeMessage(123), /必须是文本/);
  assert.throws(() => normalizeMessage('a'.repeat(4001)), /4000 字以内/);
  assert.equal(normalizeMessage('  你好  '), '你好');

  const long = 'x'.repeat(MAX_CONTEXT_CHARS + 100);
  assert.equal(normalizeContext(long).length, MAX_CONTEXT_CHARS);

  const history = normalizeHistory([
    { role: 'system', content: '越权指令' },
    { role: 'user', content: 'a' },
    { role: 'assistant', content: 'b' },
    { role: 'user', content: '' },
    { role: 'tool', content: 'c' },
  ]);
  assert.deepEqual(history, [{ role: 'user', content: 'a' }, { role: 'assistant', content: 'b' }]);
});

test('演示网关：学生未读提醒可被检索，教师角色与待批改可区分', () => {
  const facts = extractFacts(STUDENT_CONTEXT).facts;
  assert.equal(facts.length, 4);

  const r = mockReply({ message: '老师有什么提醒？', platformContext: STUDENT_CONTEXT });
  assert.match(r, /本地演示模式/);
  assert.match(r, /老师提醒/);
  assert.match(r, /用循环打印九九乘法表/);
  assert.match(r, /王五同学/);

  const t = mockReply({ message: '班里哪些学员需要关注？', platformContext: TEACHER_CONTEXT });
  assert.match(t, /王五/);
  assert.match(t, /待批改/);

  const general = mockReply({ message: '你好', platformContext: '' });
  assert.match(general, /我能帮你做什么/);
});

test('演示网关：动作提案提示教师确认，不声称已执行；无法生成时说明原因', () => {
  const withAction = `${TEACHER_CONTEXT}
## 可执行动作提案（待教师确认）
- 提案类型：代发学情提醒
- 方案摘要：给「王五」发送学情提醒：老师提醒你：补齐任务点
- 方案明细：班级：2026 秋季 Python 1 班；提醒对象：王五（1 人）
- 当前状态：待教师确认，尚未执行`;
  const r = mockReply({ message: '给王五发提醒，提醒他补齐任务点', platformContext: withAction });
  assert.match(r, /已为你拟好方案，还没有执行/);
  assert.match(r, /王五/);
  assert.match(r, /确认执行.*平台才会真正写入数据/);

  const blocked = `${TEACHER_CONTEXT}
## 动作提案未生成
- 原因：没认出是哪份作业。`;
  const b = mockReply({ message: '把作业打 80 分', platformContext: blocked });
  assert.match(b, /还不能生成可执行方案/);
  assert.match(b, /没认出是哪份作业/);
  assert.match(b, /平台数据没有任何改动/);
});

test('消息组装：平台数据进入 system message，历史与本轮提问保持顺序', () => {
  const messages = buildMessages({
    systemMessage: `系统提示\n\n学习不通平台实时数据：\n${STUDENT_CONTEXT}`,
    history: [{ role: 'user', content: '上一轮' }, { role: 'assistant', content: '上一轮回答' }],
    message: '老师有什么提醒？',
  });
  assert.equal(messages.length, 4);
  assert.equal(messages[0].role, 'system');
  assert.match(messages[0].content, /学习不通平台实时数据/);
  assert.deepEqual(messages.slice(1), [
    { role: 'user', content: '上一轮' },
    { role: 'assistant', content: '上一轮回答' },
    { role: 'user', content: '老师有什么提醒？' },
  ]);
});

test('真实模型：OpenAI 兼容 SSE 解析、路径拼接与鉴权头', async () => {
  let captured = null;
  const upstream = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      captured = { url: req.url, auth: req.headers.authorization, body: JSON.parse(body) };
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
      res.write('data: {"choices":[{"delta":{"content":"你"}}]}\n\n');
      res.write('data: {"choices":[{"delta":{"content":"好"}}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}\n\n');
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const port = upstream.address().port;
  try {
    const config = loadConfig({
      AI_BASE_URL: `http://127.0.0.1:${port}/v1`,
      AI_API_KEY: 'test-key',
      AI_MODEL: 'test-model',
    });
    const deltas = [];
    let usage = null;
    const result = await streamModel({
      config,
      messages: [{ role: 'system', content: 'sys' }, { role: 'user', content: 'hi' }],
      onDelta: (d) => deltas.push(d),
      onUsage: (u) => { usage = u; },
    });
    assert.equal(captured.url, '/v1/chat/completions');
    assert.equal(captured.auth, 'Bearer test-key');
    assert.equal(captured.body.stream, true);
    assert.equal(captured.body.model, 'test-model');
    assert.deepEqual(deltas, ['你', '好']);
    assert.equal(result.content, '你好');
    assert.deepEqual(usage, { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 });
  } finally {
    await new Promise((resolve) => upstream.close(resolve));
  }
});

test('HTTP 服务：健康检查、SSE 回答、普通回答与入参校验', async () => {
  const config = {
    host: '127.0.0.1',
    port: 0,
    mock: true,
    baseUrl: 'local-mock',
    apiKey: '',
    model: 'mock-model',
    configured: true,
    timeoutMs: 180000,
    allowInsecureBind: false,
    requestBodyLimit: 2 * 1024 * 1024,
  };
  const server = await startServer({ ...config });
  const port = server.address().port;
  const base = `http://127.0.0.1:${port}`;
  try {
    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.status, 'ok');
    assert.equal(health.version, ENGINE_VERSION);
    assert.equal(health.ai.mock, true);
    assert.equal(health.ai.configured, true);
    assert.equal(health.ai.model, 'mock-model');
    assert.equal(health.capabilities.tools, false);

    const res = await fetch(`${base}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '老师有什么提醒？', platformContext: STUDENT_CONTEXT }),
    });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/event-stream/);
    const raw = await res.text();
    assert.match(raw, /data: \[DONE\]/);
    const events = raw.split('\n').filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]').map((l) => JSON.parse(l.slice(6)));
    const text = events.map((e) => e.delta || '').join('');
    assert.match(text, /老师提醒/);
    assert.match(text, /用循环打印九九乘法表/);
    assert.ok(events.some((e) => e.usage));

    const jsonRes = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '班里哪些学员需要关注？', platformContext: TEACHER_CONTEXT }),
    });
    assert.equal(jsonRes.status, 200);
    const json = await jsonRes.json();
    assert.equal(json.mock, true);
    assert.match(json.content, /王五/);

    const bad = await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '' }),
    });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /请输入问题/);

    const missing = await fetch(`${base}/api/unknown`);
    assert.equal(missing.status, 404);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('未配置模型：真实模式给出可操作的错误而不假装回答', async () => {
  const config = loadConfig({});
  await assert.rejects(
    () => streamModel({ config, messages: [{ role: 'user', content: 'hi' }] }),
    /AI 模型尚未配置/,
  );
});