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

// ---------------------------------------------------------------------------
// v0.0.17 免费模型池：动态读取免费列表、额度用完/失败自动换下一个、状态冷却
// ---------------------------------------------------------------------------

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { derivePricingUrl } from '../src/config.js';
import { FreeModelPool, classifyFailure, nextShanghaiMidnight, orderModels, isFreePricingEntry } from '../src/pool.js';

function sseReply(res, chunks) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8' });
  for (const c of chunks) {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`);
  }
  res.write('data: [DONE]\n\n');
  res.end();
}

function jsonReply(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(body));
}

async function startFakeRelay({ pricing, behaviors }) {
  const calls = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/api/pricing') return jsonReply(res, 200, { data: pricing });
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      calls.push(body.model);
      const handler = behaviors[body.model];
      if (!handler) return jsonReply(res, 404, { error: { message: 'unknown model' } });
      handler(res, body);
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { server, calls, base: `http://127.0.0.1:${server.address().port}` };
}

const POOL_PRICING = [
  { model_name: 'paid-model', model_ratio: 0.5, model_price: 0, enable_groups: ['free'], supported_endpoint_types: ['openai'] },
  { model_name: 'broken-daily', model_ratio: 0, model_price: 0, enable_groups: ['free'], supported_endpoint_types: ['openai'] },
  { model_name: 'good-model', model_ratio: 0, model_price: 0, enable_groups: ['free'], supported_endpoint_types: ['openai'] },
  { model_name: 'vip-only-free', model_ratio: 0, model_price: 0, enable_groups: ['vip'], supported_endpoint_types: ['openai'] },
  { model_name: 'embed-only', model_ratio: 0, model_price: 0, enable_groups: ['free'], supported_endpoint_types: ['embeddings'] },
];

test('免费池配置：推导定价地址、只筛选免费文本模型并应用首选顺序', () => {
  const c = loadConfig({ AI_FREE_POOL: '1', AI_API_KEY: 'k' });
  assert.equal(c.freePool, true);
  assert.equal(c.mock, false);
  assert.equal(c.configured, true);
  assert.equal(c.baseUrl, 'https://astra.badhope.top/v1/chat/completions');
  assert.equal(c.pricingUrl, 'https://astra.badhope.top/api/pricing');
  assert.equal(derivePricingUrl('https://relay.example.com/api/v1'), 'https://relay.example.com/api/pricing');
  assert.equal(loadConfig({ AI_FREE_POOL: '1' }).configured, false);

  assert.equal(isFreePricingEntry(POOL_PRICING[0]), false);
  assert.equal(isFreePricingEntry(POOL_PRICING[1]), true);
  assert.equal(isFreePricingEntry(POOL_PRICING[3]), false);
  assert.equal(isFreePricingEntry(POOL_PRICING[4]), false);
  const ordered = orderModels(['a', 'b', 'c', 'd'], ['c']);
  assert.equal(ordered[0], 'c');
  assert.equal(new Set(ordered).size, 4);
});

test('免费池切换：首个模型今日额度用完就冷却，自动换下一个并在下次请求继续使用', async () => {
  const calls = [];
  const relay = await startFakeRelay({
    pricing: POOL_PRICING,
    behaviors: {
      'broken-daily': (res) => jsonReply(res, 429, {
        error: { message: '该免费模型今日全站额度已用完，换其他免费模型或明天再试。', type: 'site_daily_limit', code: 'site_daily_limit' },
      }),
      'good-model': (res) => sseReply(res, ['今天', '先把任务点补齐']),
    },
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-pool-'));
  const stateFile = path.join(dir, 'pool.json');
  const config = loadConfig({
    AI_FREE_POOL: '1',
    AI_BASE_URL: `${relay.base}/v1`,
    AI_API_KEY: 'test-key',
    AI_PRICING_URL: `${relay.base}/api/pricing`,
    AI_FREE_PREFER: 'broken-daily,good-model',
    AI_POOL_STATE_FILE: stateFile,
    AI_ATTEMPT_TIMEOUT_MS: '2000',
    AI_POOL_DEADLINE_MS: '10000',
  });
  const pool = new FreeModelPool(config, { logger: { warn() {} } });
  const models = [];
  const deltas = [];
  try {
    const first = await pool.run({
      config,
      messages: [{ role: 'user', content: '你好' }],
      onModel: (name, info) => models.push({ name, ...info }),
      onDelta: (d) => deltas.push(d),
    });
    assert.equal(first.model, 'good-model');
    assert.equal(first.switched, true);
    assert.equal(first.attempts, 2);
    assert.equal(deltas.join(''), '今天先把任务点补齐');
    assert.deepEqual(models, [{ name: 'good-model', model: 'good-model', switched: true, attempts: 2 }]);
    assert.deepEqual(relay.calls, ['broken-daily', 'good-model']);
    const desc = pool.describe();
    assert.equal(desc.total, 2);
    assert.equal(desc.available, 1);
    assert.equal(desc.cooling, 1);
    assert.equal(desc.activeModel, 'good-model');
    const h = pool.health['broken-daily'];
    assert.equal(h.reason, 'quota');
    assert.ok(h.cooldownUntil > Date.now());

    // 下一次请求直接从 good-model 开始，不再先撞已经冷却的模型
    const second = await pool.run({ config, messages: [{ role: 'user', content: '再来' }] });
    assert.equal(second.model, 'good-model');
    assert.equal(second.switched, false);
    assert.deepEqual(relay.calls, ['broken-daily', 'good-model', 'good-model']);

    // 状态落盘：新实例读取后仍记得冷却，首个候选仍是 good-model
    const restored = new FreeModelPool(config, { logger: { warn() {} } });
    await restored.ensureModels();
    assert.equal(restored.candidates(Date.now())[0], 'good-model');
    assert.equal(restored.candidates(Date.now()).includes('broken-daily'), false);
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('免费池切换：空回复、5xx 都换下一个；全局额度耗尽后所有模型一起休息', async () => {
  const relay = await startFakeRelay({
    pricing: POOL_PRICING,
    behaviors: {
      'broken-daily': (res) => sseReply(res, []),
      'good-model': (res) => sseReply(res, ['可以继续']),
    },
  });
  const config = loadConfig({
    AI_FREE_POOL: '1', AI_BASE_URL: `${relay.base}/v1`, AI_API_KEY: 'test-key',
    AI_PRICING_URL: `${relay.base}/api/pricing`, AI_FREE_PREFER: 'broken-daily,good-model',
    AI_ATTEMPT_TIMEOUT_MS: '2000', AI_POOL_DEADLINE_MS: '10000',
  });
  const pool = new FreeModelPool(config, { logger: { warn() {} } });
  try {
    const r = await pool.run({ config, messages: [{ role: 'user', content: '在吗' }] });
    assert.equal(r.model, 'good-model');
    assert.equal(r.attempts, 2);
    assert.equal(pool.health['broken-daily'].reason, 'empty');
  } finally {
    await new Promise((resolve) => relay.server.close(resolve));
  }

  // 全局每人每天额度用完：一触发就把所有模型冷却，下一轮不再打上游
  const relay2 = await startFakeRelay({
    pricing: POOL_PRICING,
    behaviors: {
      'broken-daily': (res) => jsonReply(res, 429, { error: { message: '今天的免费对话额度已用完（每人每天 100 条）', type: 'user_daily_limit', code: 'user_daily_limit' } }),
      'good-model': (res) => sseReply(res, ['不应被调用']),
    },
  });
  const config2 = loadConfig({
    AI_FREE_POOL: '1', AI_BASE_URL: `${relay2.base}/v1`, AI_API_KEY: 'test-key',
    AI_PRICING_URL: `${relay2.base}/api/pricing`, AI_FREE_PREFER: 'broken-daily,good-model',
    AI_ATTEMPT_TIMEOUT_MS: '2000', AI_POOL_DEADLINE_MS: '10000',
  });
  const pool2 = new FreeModelPool(config2, { logger: { warn() {} } });
  try {
    await assert.rejects(() => pool2.run({ config: config2, messages: [{ role: 'user', content: '在吗' }] }), /免费模型暂时都不可用/);
    assert.deepEqual(relay2.calls, ['broken-daily']);
    assert.equal(pool2.candidates(Date.now()).length, 0);
    await assert.rejects(() => pool2.run({ config: config2, messages: [{ role: 'user', content: '再试' }] }), /免费模型暂时都在休息/);
    assert.deepEqual(relay2.calls, ['broken-daily']);
    assert.ok(pool2.health['good-model'].cooldownUntil > Date.now());
  } finally {
    await new Promise((resolve) => relay2.server.close(resolve));
  }

  // 冷却归类：超时/网络错误只冷却 2 分钟；额度耗尽冷却到北京时间次日零点后
  const at = Date.parse('2026-12-25T04:00:00Z'); // 北京时间 12:00
  const net = classifyFailure({ kind: 'timeout' }, at);
  assert.equal(net.reason, 'network');
  assert.equal(net.cooldownMs, 2 * 60 * 1000);
  const quota = classifyFailure({ status: 429, code: 'site_daily_limit', message: '该模型今日个人免费额度已用完' }, at);
  assert.equal(quota.reason, 'quota');
  assert.equal(quota.global, false);
  assert.equal(at + quota.cooldownMs, nextShanghaiMidnight(at));
});

test('HTTP 免费池：SSE 先宣布实际模型再输出，健康检查给出池摘要', async () => {
  const relay = await startFakeRelay({
    pricing: POOL_PRICING,
    behaviors: {
      'broken-daily': (res) => jsonReply(res, 503, { error: { message: '模型暂时不可用，请稍后重试', code: 'upstream_error' } }),
      'good-model': (res) => sseReply(res, ['你好', '，世界']),
    },
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'studyflow-pool-http-'));
  const config = loadConfig({
    AI_FREE_POOL: '1',
    AI_BASE_URL: `${relay.base}/v1`,
    AI_API_KEY: 'test-key',
    AI_PRICING_URL: `${relay.base}/api/pricing`,
    AI_FREE_PREFER: 'broken-daily,good-model',
    AI_POOL_STATE_FILE: path.join(dir, 'pool.json'),
    AI_ATTEMPT_TIMEOUT_MS: '2000',
    AI_POOL_DEADLINE_MS: '10000',
  });
  const server = await startServer({ ...config, port: 0 }, { poolDeps: { logger: { warn() {} } } });
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await fetch(`${base}/api/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '你好', platformContext: STUDENT_CONTEXT }),
    });
    assert.equal(res.status, 200);
    const raw = await res.text();
    const events = raw.split('\n').filter((l) => l.startsWith('data: ') && l !== 'data: [DONE]').map((l) => JSON.parse(l.slice(6)));
    const modelEvent = events.find((e) => e.model);
    assert.deepEqual(modelEvent, { model: 'good-model', switched: true, attempts: 2 });
    assert.equal(events.map((e) => e.delta || '').join(''), '你好，世界');
    assert.equal(events.some((e) => e.error), false);

    const health = await (await fetch(`${base}/api/health`)).json();
    assert.equal(health.version, '0.0.20');
    assert.equal(health.status, 'ok');
    assert.equal(health.ai.mode, 'free-pool');
    assert.equal(health.ai.mock, false);
    assert.equal(health.ai.configured, true);
    assert.equal(health.ai.model, 'good-model');
    assert.deepEqual({ total: health.ai.pool.total, available: health.ai.pool.available, cooling: health.ai.pool.cooling }, { total: 2, available: 1, cooling: 1 });
    assert.equal(health.capabilities.freePool, true);

    const json = await (await fetch(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: '再问一句' }),
    })).json();
    assert.equal(json.model, 'good-model');
    assert.equal(json.content, '你好，世界');
    assert.equal(json.mock, false);
    assert.deepEqual(relay.calls, ['broken-daily', 'good-model', 'good-model']);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await new Promise((resolve) => relay.server.close(resolve));
    fs.rmSync(dir, { recursive: true, force: true });
  }
});