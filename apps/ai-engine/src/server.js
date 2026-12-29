/**
 * 学习不通 AI 引擎入口。
 *
 * 只保留平台真正用到的能力：健康检查、普通回答、SSE 流式回答。
 * 无构建步骤；Express 5 负责路由与 JSON 请求体，eventsource-parser 解析标准 SSE。
 */

import http from 'node:http';
import express from 'express';
import { pathToFileURL } from 'node:url';
import { loadConfig, describeConfig, isLoopbackHost } from './config.js';
import { InputError, normalizeContext, normalizeHistory, normalizeMessage, buildMessages } from './context.js';
import { buildSystemMessage } from './prompts.js';
import { mockReply } from './mock.js';
import { streamModel, ModelError } from './model.js';
import { FreeModelPool } from './pool.js';

export const ENGINE_NAME = '学习不通 AI 引擎';
export const ENGINE_VERSION = '0.18.0';

function sendJson(res, status, body, extraHeaders = {}) {
  if (res.writableEnded) return;
  res.status(status);
  res.set({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.json(body);
}

function parseChatInput(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new InputError('请求体需要是 JSON 对象');
  const message = normalizeMessage(body.message);
  const platformContext = normalizeContext(body.platformContext);
  const history = normalizeHistory(body.history);
  return { message, platformContext, history };
}

function estimateUsage(content) {
  const completion = Math.max(1, Math.ceil(String(content).length / 2));
  return { prompt_tokens: 0, completion_tokens: completion, total_tokens: completion };
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function writeSse(res, payload) {
  if (!res.writableEnded && !res.destroyed) res.write(`data: ${typeof payload === 'string' ? payload : JSON.stringify(payload)}\n\n`);
}

/** 演示模式也按小段输出，让前端呈现逐字出现的阅读节奏。 */
async function streamMockReply(res, content, signal) {
  const chunks = String(content).match(/[\s\S]{1,36}/g) || [String(content)];
  for (const delta of chunks) {
    if (signal?.aborted || res.writableEnded) return;
    writeSse(res, { delta });
    await sleep(4);
  }
  if (!res.writableEnded) writeSse(res, { usage: estimateUsage(content) });
}

async function handleStream(req, res, config, input, pool = null) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
    'X-Content-Type-Options': 'nosniff',
  });
  res.flushHeaders?.();

  const ac = new AbortController();
  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
      ac.abort();
    }
  });

  try {
    if (config.mock) {
      const content = mockReply({ message: input.message, platformContext: input.platformContext });
      await streamMockReply(res, content, ac.signal);
    } else {
      const messages = buildMessages({
        systemMessage: buildSystemMessage(input.platformContext),
        history: input.history,
        message: input.message,
      });
      if (pool) {
        const result = await pool.run({
          config,
          messages,
          signal: ac.signal,
          onModel: (name, info) => writeSse(res, { model: name, switched: !!info.switched, attempts: info.attempts }),
          onDelta: (delta) => writeSse(res, { delta }),
          onUsage: (usage) => writeSse(res, { usage }),
        });
        if (result.aborted) clientClosed = true;
      } else {
        const result = await streamModel({
          config,
          messages,
          signal: ac.signal,
          onDelta: (delta) => writeSse(res, { delta }),
          onUsage: (usage) => writeSse(res, { usage }),
        });
        if (result.aborted) clientClosed = true;
      }
    }
  } catch (err) {
    if (!clientClosed && !res.writableEnded) {
      const message = err instanceof ModelError ? err.message : 'AI 引擎暂时没有回应，请稍后再试';
      writeSse(res, { error: message });
    }
  } finally {
    if (!res.writableEnded) {
      writeSse(res, '[DONE]');
      res.end();
    }
  }
}

async function handleChat(req, res, config, input, pool = null) {
  if (config.mock) {
    const content = mockReply({ message: input.message, platformContext: input.platformContext });
    return sendJson(res, 200, { content, model: 'mock-model', mock: true, usage: estimateUsage(content) });
  }
  const messages = buildMessages({
    systemMessage: buildSystemMessage(input.platformContext),
    history: input.history,
    message: input.message,
  });
  try {
    const result = pool ? await pool.run({ config, messages }) : await streamModel({ config, messages });
    sendJson(res, 200, {
      content: result.content,
      model: result.model || config.model,
      mock: false,
      usage: result.usage || estimateUsage(result.content),
      ...(pool ? { attempts: result.attempts || 1, switched: !!result.switched } : {}),
    });
  } catch (err) {
    const message = err instanceof ModelError ? err.message : 'AI 引擎暂时没有回应，请稍后再试';
    sendJson(res, 502, { error: message });
  }
}

export function createHandler(config = loadConfig(), options = {}) {
  const pool = config.freePool ? (options.pool || new FreeModelPool(config, options.poolDeps || {})) : null;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: config.requestBodyLimit }));

  app.get('/', (req, res) => {
    sendJson(res, 200, {
      name: ENGINE_NAME,
      engine: 'studyflow-ai',
      version: ENGINE_VERSION,
      endpoints: { health: '/api/health', chat: '/api/chat', stream: '/api/chat/stream' },
    });
  });

  app.get('/api/health', (req, res) => {
    sendJson(res, 200, {
      status: config.mock || config.configured ? 'ok' : 'degraded',
      time: Date.now(),
      uptime: Math.floor(process.uptime()),
      engine: 'studyflow-ai',
      version: ENGINE_VERSION,
      ai: describeConfig(config, pool),
      capabilities: { streaming: true, platformContext: true, tools: false, freePool: Boolean(pool) },
    });
  });

  app.post('/api/chat/stream', async (req, res) => {
    const input = parseChatInput(req.body);
    await handleStream(req, res, config, input, pool);
  });

  app.post('/api/chat', async (req, res) => {
    const input = parseChatInput(req.body);
    await handleChat(req, res, config, input, pool);
  });

  app.use((req, res) => sendJson(res, 404, { error: '接口不存在' }));

  app.use((err, req, res, next) => {
    if (res.headersSent) {
      if (!res.writableEnded) {
        writeSse(res, { error: err?.message || '请求处理失败' });
        writeSse(res, '[DONE]');
        res.end();
      }
      return;
    }
    if (err?.type === 'entity.parse.failed') return sendJson(res, 400, { error: '请求格式不正确（需要 JSON）' });
    if (err?.type === 'entity.too.large') return sendJson(res, 413, { error: '请求内容过大' });
    const status = Number(err?.status) || 500;
    if (status >= 500) console.error('[学习不通 AI] 请求处理失败:', err?.message || err);
    return sendJson(res, status, { error: status >= 500 ? '服务器内部错误' : err.message });
  });

  return app;
}

export function startServer(config = loadConfig(), options = {}) {
  if (!isLoopbackHost(config.host) && !config.allowInsecureBind) {
    throw new Error(
      `拒绝启动：HOST=${config.host} 不是回环地址。AI 引擎只应被平台内网调用；` +
        '如确需在容器网络监听 0.0.0.0，请显式设置 ALLOW_INSECURE_BIND=1（不要映射宿主端口）。',
    );
  }
  const pool = config.freePool ? (options.pool || new FreeModelPool(config, options.poolDeps || {})) : null;
  const server = http.createServer(createHandler(config, { ...options, pool }));
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(config.port, config.host, () => {
      const mode = config.mock ? '本地演示模式' : (config.configured ? `模型 ${config.model}` : '未配置模型');
      const modeText = config.freePool ? `免费模型池（${pool.describe().activeModel || '正在读取免费模型…'}）` : mode;
      console.log(`[学习不通 AI] 引擎已启动: http://${config.host === '0.0.0.0' ? '127.0.0.1' : config.host}:${config.port} （${modeText}）`);
      if (pool) {
        pool.ensureModels()
          .then(() => console.log(`[学习不通 AI] 免费模型池已就绪：${pool.models.length} 个，当前 ${pool.describe().activeModel || '—'}`))
          .catch((err) => console.warn(`[学习不通 AI] 初始化免费模型池失败：${err?.message || err}`));
      }
      resolve(server);
    });
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  let server;
  try {
    const config = loadConfig();
    server = await startServer(config);
    const shutdown = (signal) => {
      console.log(`[学习不通 AI] 收到 ${signal}，正在关闭…`);
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 2000).unref();
    };
    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error(`[学习不通 AI] 启动失败: ${err?.message || err}`);
    process.exit(1);
  }
}