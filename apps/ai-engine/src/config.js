/**
 * 配置读取：只认少量必要环境变量，启动时校验并给出可操作的错误信息。
 */

const DEFAULT_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_MODEL = '';

function parsePort(value, fallback = 3001) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) return fallback;
  return n;
}

export function normalizeBaseUrl(raw) {
  const base = String(raw || DEFAULT_BASE_URL).trim().replace(/\/+$/, '');
  if (!base) return DEFAULT_BASE_URL;
  if (/\/chat\/completions$/i.test(base)) return base;
  return `${base}/chat/completions`;
}

export function isLoopbackHost(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

export function loadConfig(env = process.env) {
  const host = String(env.HOST || '127.0.0.1').trim() || '127.0.0.1';
  const port = parsePort(env.PORT, 3001);
  const mock = env.AI_MOCK === '1';
  const baseUrl = normalizeBaseUrl(env.AI_BASE_URL || DEFAULT_BASE_URL);
  const apiKey = String(env.AI_API_KEY || '').trim();
  const model = String(env.AI_MODEL || DEFAULT_MODEL).trim();
  const timeoutMs = Math.max(5000, Number(env.AI_TIMEOUT_MS) || 180000);
  const configured = mock || Boolean(apiKey && model);

  return {
    host,
    port,
    mock,
    baseUrl,
    apiKey,
    model: mock ? 'mock-model' : model,
    configured,
    timeoutMs,
    allowInsecureBind: env.ALLOW_INSECURE_BIND === '1',
    requestBodyLimit: Math.max(64 * 1024, Number(env.REQUEST_BODY_LIMIT) || 2 * 1024 * 1024),
  };
}

/** 给 /api/health 与日志使用的安全摘要：不包含任何密钥或完整 Key。 */
export function describeConfig(config) {
  return {
    baseUrl: config.mock ? 'local-mock' : config.baseUrl,
    model: config.model || '',
    configured: config.configured,
    mock: config.mock,
  };
}