/**
 * 配置读取：只认少量必要环境变量，启动时校验并给出可操作的错误信息。
 *
 * 两种真实模型接入方式：
 * - 单模型：AI_BASE_URL + AI_API_KEY + AI_MODEL（任意 OpenAI 兼容接口）
 * - 免费模型池：AI_FREE_POOL=1 + AI_BASE_URL + AI_API_KEY（自动从中转站的
 *   定价列表里筛选免费模型；某个用完或不可用就换下一个）
 */

const DEFAULT_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_FREE_BASE_URL = 'https://astra.badhope.top/v1';

function parsePort(value, fallback = 3001) {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 1 || n > 65535) return fallback;
  return n;
}

function clampInt(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function parseList(raw) {
  return String(raw || '')
    .split(/[,\n]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function normalizeBaseUrl(raw, fallback = DEFAULT_BASE_URL) {
  const base = String(raw || fallback).trim().replace(/\/+$/, '');
  if (!base) return fallback;
  if (/\/chat\/completions$/i.test(base)) return base;
  return `${base}/chat/completions`;
}

/** 从 OpenAI 兼容根地址推导 New API 风格的公开定价接口（/api/pricing）。 */
export function derivePricingUrl(baseUrl) {
  try {
    return `${new URL(baseUrl).origin}/api/pricing`;
  } catch {
    return '';
  }
}

export function isLoopbackHost(host) {
  return host === '127.0.0.1' || host === 'localhost' || host === '::1' || host === '[::1]';
}

export function loadConfig(env = process.env) {
  const host = String(env.HOST || '127.0.0.1').trim() || '127.0.0.1';
  const port = parsePort(env.PORT, 3001);
  const mock = env.AI_MOCK === '1';
  const freePool = !mock && env.AI_FREE_POOL === '1';
  const baseUrl = normalizeBaseUrl(env.AI_BASE_URL || (freePool ? DEFAULT_FREE_BASE_URL : DEFAULT_BASE_URL));
  const apiKey = String(env.AI_API_KEY || '').trim();
  const model = String(env.AI_MODEL || '').trim();
  const timeoutMs = Math.max(5000, Number(env.AI_TIMEOUT_MS) || 180000);
  const pricingUrl = String(env.AI_PRICING_URL || derivePricingUrl(baseUrl)).trim();
  const preferModels = parseList(env.AI_FREE_PREFER);
  const fallbackModels = parseList(env.AI_FREE_FALLBACK_MODELS || (freePool ? model : ''));
  const poolRefreshMs = clampInt(env.AI_POOL_REFRESH_MS, 300000, 10000, 3600000);
  const attemptTimeoutMs = clampInt(env.AI_ATTEMPT_TIMEOUT_MS, 35000, 1000, timeoutMs);
  const poolMaxAttempts = clampInt(env.AI_POOL_MAX_ATTEMPTS, 8, 1, 20);
  const poolDeadlineMs = clampInt(env.AI_POOL_DEADLINE_MS, 100000, 5000, 600000);
  const poolStateFile = String(env.AI_POOL_STATE_FILE || '').trim();
  const configured = mock || Boolean(freePool ? (apiKey && pricingUrl) : (apiKey && model));

  return {
    host,
    port,
    mock,
    freePool,
    baseUrl,
    apiKey,
    model: mock ? 'mock-model' : model,
    configured,
    timeoutMs,
    pricingUrl,
    preferModels,
    fallbackModels,
    poolRefreshMs,
    attemptTimeoutMs,
    poolMaxAttempts,
    poolDeadlineMs,
    poolStateFile,
    allowInsecureBind: env.ALLOW_INSECURE_BIND === '1',
    requestBodyLimit: Math.max(64 * 1024, Number(env.REQUEST_BODY_LIMIT) || 2 * 1024 * 1024),
  };
}

/** 给 /api/health 与日志使用的安全摘要：不包含任何密钥或完整 Key。 */
export function describeConfig(config, pool = null) {
  const poolInfo = config.freePool
    ? (pool ? pool.describe() : { enabled: true, total: 0, available: 0, cooling: 0, activeModel: '', lastRefreshAt: null, refreshFailed: false })
    : undefined;
  return {
    mode: config.mock ? 'mock' : (config.freePool ? 'free-pool' : 'single'),
    baseUrl: config.mock ? 'local-mock' : config.baseUrl,
    model: config.mock
      ? 'mock-model'
      : (config.freePool ? (poolInfo?.activeModel || '免费模型池') : config.model || ''),
    configured: config.configured,
    mock: config.mock,
    ...(poolInfo ? { pool: poolInfo } : {}),
  };
}