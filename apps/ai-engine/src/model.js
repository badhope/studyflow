/**
 * OpenAI 兼容模型调用：只做一件事——把平台消息流式转发为 delta。
 * 不引入第三方 SDK，不把 API Key 写进日志或错误信息。
 */

export class ModelError extends Error {
  constructor(message, info = {}) {
    super(message);
    this.name = 'ModelError';
    Object.assign(this, info);
  }
}

function cleanDetail(text) {
  return String(text || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

function parseRetryAfter(value) {
  const raw = String(value || '').trim();
  if (!raw) return 0;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds > 0) return Math.round(seconds * 1000);
  const at = Date.parse(raw);
  if (Number.isFinite(at) && at > Date.now()) return at - Date.now();
  return 0;
}

async function readErrorInfo(res) {
  let raw = '';
  try {
    raw = await res.text();
  } catch {
    return { message: '', code: '', type: '', retryAfterMs: parseRetryAfter(res.headers.get('retry-after')) };
  }
  let message = raw;
  let code = '';
  let type = '';
  try {
    const json = JSON.parse(raw);
    const err = json?.error && typeof json.error === 'object' ? json.error : json;
    message = err?.message || json?.message || raw;
    code = String(err?.code || json?.code || '');
    type = String(err?.type || json?.type || '');
  } catch {
    /* 非 JSON 错误正文，按纯文本截断 */
  }
  return {
    message: cleanDetail(message),
    code: code.slice(0, 80),
    type: type.slice(0, 80),
    retryAfterMs: parseRetryAfter(res.headers.get('retry-after')),
  };
}

function extractContent(json) {
  const choice = json?.choices?.[0];
  const content = choice?.delta?.content ?? choice?.message?.content;
  return typeof content === 'string' ? content : '';
}

function extractUsage(json) {
  const usage = json?.usage;
  if (!usage) return null;
  const prompt = Number(usage.prompt_tokens) || 0;
  const completion = Number(usage.completion_tokens) || 0;
  const total = Number(usage.total_tokens) || prompt + completion;
  if (!prompt && !completion && !total) return null;
  return { prompt_tokens: prompt, completion_tokens: completion, total_tokens: total };
}

function inlineError(json, modelName) {
  const err = json?.error && typeof json.error === 'object' ? json.error : null;
  if (!err) return null;
  const detail = cleanDetail(err.message || '模型服务返回错误');
  return new ModelError(`模型服务返回错误${detail ? `：${detail}` : ''}`, {
    status: 200,
    code: String(err.code || '').slice(0, 80),
    type: String(err.type || '').slice(0, 80),
    model: modelName,
  });
}

/**
 * 调用 OpenAI 兼容 /chat/completions 并流式回调 delta。
 * @param {object} opts
 * @param {ReturnType<import('./config.js').loadConfig>} opts.config
 * @param {Array<{role:string, content:string}>} opts.messages
 * @param {string} [opts.model] 覆盖 config.model（免费模型池逐个尝试时使用）
 * @param {AbortSignal} [opts.signal]
 * @param {(delta: string) => void} [opts.onDelta]
 * @param {(usage: object) => void} [opts.onUsage]
 */
export async function streamModel({ config, messages, model, signal, onDelta, onUsage }) {
  if (!config.configured) {
    throw new ModelError('AI 模型尚未配置：请设置 AI_BASE_URL、AI_API_KEY 与 AI_MODEL，或设置 AI_FREE_POOL=1 使用免费模型池，或开启 AI_MOCK=1 使用演示模式');
  }
  const modelName = model || config.model;

  const controller = new AbortController();
  let timedOutKind = '';
  const onOuterAbort = () => controller.abort(signal.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onOuterAbort, { once: true });
  }

  const totalTimeoutMs = Math.max(1000, Number(config.timeoutMs) || 180000);
  const firstTokenTimeoutMs = Math.max(1000, Number(config.firstTokenTimeoutMs) || totalTimeoutMs);
  let firstTokenTimer = setTimeout(() => {
    timedOutKind = 'first_token';
    controller.abort(new Error('timeout'));
  }, firstTokenTimeoutMs);
  const totalTimer = setTimeout(() => {
    timedOutKind = 'total';
    controller.abort(new Error('timeout'));
  }, totalTimeoutMs);
  const clearFirstTokenTimer = () => {
    if (firstTokenTimer) {
      clearTimeout(firstTokenTimer);
      firstTokenTimer = null;
    }
  };

  let fullText = '';
  let usage = null;
  const emit = (delta) => {
    if (!delta) return;
    clearFirstTokenTimer();
    fullText += delta;
    onDelta?.(delta);
  };
  const emitUsage = (u) => {
    if (!u) return;
    usage = u;
    onUsage?.(u);
  };

  try {
    const res = await fetch(config.baseUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: modelName,
        messages,
        stream: true,
        temperature: 0.4,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const info = await readErrorInfo(res);
      throw new ModelError(`模型服务返回 ${res.status}${info.message ? `：${info.message}` : ''}`, {
        status: res.status,
        code: info.code,
        type: info.type,
        retryAfterMs: info.retryAfterMs,
        model: modelName,
      });
    }
    if (!res.body) throw new ModelError('模型服务没有返回内容', { kind: 'empty', model: modelName });

    const contentType = String(res.headers.get('content-type') || '').toLowerCase();

    // 少数兼容端点会忽略 stream 标志，直接返回整段 JSON。
    if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
      const json = await res.json().catch(() => null);
      if (!json) throw new ModelError('模型服务返回了无法解析的内容', { kind: 'bad_response', model: modelName });
      const inline = inlineError(json, modelName);
      if (inline) throw inline;
      emit(extractContent(json));
      emitUsage(extractUsage(json));
      return { content: fullText, usage, aborted: false, model: modelName };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const handleLine = (rawLine) => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') return;
      let json;
      try {
        json = JSON.parse(payload);
      } catch {
        return; /* 忽略无法解析的 SSE 行，不影响后续内容 */
      }
      const inline = inlineError(json, modelName);
      if (inline) throw inline;
      emit(extractContent(json));
      emitUsage(extractUsage(json));
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          handleLine(buffer.slice(0, idx));
          buffer = buffer.slice(idx + 1);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) handleLine(buffer);
    } finally {
      await reader.cancel().catch(() => undefined);
    }

    return { content: fullText, usage, aborted: false, model: modelName };
  } catch (err) {
    if (signal?.aborted) return { content: fullText, usage, aborted: true, model: modelName };
    if (timedOutKind === 'first_token') {
      throw new ModelError('模型响应超时（等待第一个字太久）', { kind: 'timeout', phase: 'first_token', model: modelName });
    }
    if (timedOutKind === 'total') {
      throw new ModelError('模型响应超时，请稍后重试', { kind: 'timeout', model: modelName });
    }
    if (err instanceof ModelError) {
      if (!err.model) err.model = modelName;
      if (!err.kind && !err.status) err.kind = 'network';
      throw err;
    }
    if (err?.name === 'AbortError') return { content: fullText, usage, aborted: true, model: modelName };
    throw new ModelError(`连接模型服务失败：${cleanDetail(err?.message || String(err))}`, { kind: 'network', model: modelName });
  } finally {
    clearTimeout(firstTokenTimer);
    clearTimeout(totalTimer);
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}