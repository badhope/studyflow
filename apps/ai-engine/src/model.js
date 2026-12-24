/**
 * OpenAI 兼容模型调用：只做一件事——把平台消息流式转发为 delta。
 * 不引入第三方 SDK，不把 API Key 写进日志或错误信息。
 */

export class ModelError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ModelError';
  }
}

function cleanDetail(text) {
  return String(text || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
}

async function readErrorDetail(res) {
  try {
    const raw = await res.text();
    try {
      const json = JSON.parse(raw);
      return cleanDetail(json?.error?.message || json?.message || raw);
    } catch {
      return cleanDetail(raw);
    }
  } catch {
    return '';
  }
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

/**
 * 调用 OpenAI 兼容 /chat/completions 并流式回调 delta。
 * @param {object} opts
 * @param {ReturnType<import('./config.js').loadConfig>} opts.config
 * @param {Array<{role:string, content:string}>} opts.messages
 * @param {AbortSignal} [opts.signal]
 * @param {(delta: string) => void} [opts.onDelta]
 * @param {(usage: object) => void} [opts.onUsage]
 */
export async function streamModel({ config, messages, signal, onDelta, onUsage }) {
  if (!config.configured) {
    throw new ModelError('AI 模型尚未配置：请设置 AI_BASE_URL、AI_API_KEY 与 AI_MODEL，或开启 AI_MOCK=1 使用演示模式');
  }

  const controller = new AbortController();
  let timedOut = false;
  const onOuterAbort = () => controller.abort(signal.reason);
  if (signal) {
    if (signal.aborted) controller.abort(signal.reason);
    else signal.addEventListener('abort', onOuterAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error('timeout'));
  }, config.timeoutMs);

  let fullText = '';
  let usage = null;
  const emit = (delta) => {
    if (!delta) return;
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
        model: config.model,
        messages,
        stream: true,
        temperature: 0.4,
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      const detail = await readErrorDetail(res);
      throw new ModelError(`模型服务返回 ${res.status}${detail ? `：${detail}` : ''}`);
    }
    if (!res.body) throw new ModelError('模型服务没有返回内容');

    const contentType = String(res.headers.get('content-type') || '').toLowerCase();

    // 少数兼容端点会忽略 stream 标志，直接返回整段 JSON。
    if (contentType.includes('application/json') && !contentType.includes('text/event-stream')) {
      const json = await res.json().catch(() => null);
      if (!json) throw new ModelError('模型服务返回了无法解析的内容');
      emit(extractContent(json));
      emitUsage(extractUsage(json));
      return { content: fullText, usage, aborted: false };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const handleLine = (rawLine) => {
      const line = rawLine.trim();
      if (!line.startsWith('data:')) return;
      const payload = line.slice(5).trim();
      if (!payload || payload === '[DONE]') return;
      try {
        const json = JSON.parse(payload);
        emit(extractContent(json));
        emitUsage(extractUsage(json));
      } catch {
        /* 忽略无法解析的 SSE 行，不影响后续内容 */
      }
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

    return { content: fullText, usage, aborted: false };
  } catch (err) {
    if (signal?.aborted) return { content: fullText, usage, aborted: true };
    if (timedOut) throw new ModelError('模型响应超时，请稍后重试');
    if (err instanceof ModelError) throw err;
    if (err?.name === 'AbortError') throw new ModelError('模型请求已取消');
    throw new ModelError(`连接模型服务失败：${cleanDetail(err?.message || String(err))}`);
  } finally {
    clearTimeout(timer);
    if (signal) signal.removeEventListener('abort', onOuterAbort);
  }
}