/**
 * 免费模型池：从中转站公开定价接口动态获取「真正免费」的模型，
 * 优先用上次成功的模型；一旦额度用完、限流、超时或上游不可用，
 * 就把该模型冷却一段时间并自动换下一个，后面的请求不再先撞坏模型。
 *
 * 只依赖 Node 原生能力，不引入第三方 SDK；状态可选落盘，重启后仍记得冷却。
 */

import fs from 'node:fs';
import path from 'node:path';
import { ModelError, streamModel } from './model.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const SHANGHAI_OFFSET = 8 * HOUR;

const QUOTA_WORDS = /(daily[_ ]?limit|user_daily_limit|site_daily_limit|免费.{0,10}(额度|次数).{0,8}(用完|耗尽)|(额度|次数).{0,6}(用完|耗尽)|quota.{0,16}(exceed|exhaust|insufficient)|insufficient.{0,16}quota|余额不足|点数不足|积分不足|今日.{0,10}(额度|次数).{0,6}(用完|耗尽))/i;
const GLOBAL_QUOTA_WORDS = /(user_daily_limit|guest_daily_limit|今天的免费|免费(对话|使用)?次数用完|每人每天|每日.{0,6}上限)/i;
const UPSTREAM_WORDS = /(暂时不可用|无可用通道|模型不存在|unavailable|no available|model not found)/i;

function cleanError(err) {
  return String(err?.message || err || '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/** 下一个北京时间零点（多加 3 秒缓冲，避免刚到零点又被判定为前一天）。 */
export function nextShanghaiMidnight(now = Date.now()) {
  return (Math.floor((now + SHANGHAI_OFFSET) / DAY) + 1) * DAY - SHANGHAI_OFFSET + 3000;
}

export function formatShanghaiHHMM(ts) {
  return new Date(ts + SHANGHAI_OFFSET).toISOString().slice(11, 16);
}

/** 将一次失败归类成冷却原因与时长。 */
export function classifyFailure(error, at = Date.now()) {
  const status = Number(error?.status) || 0;
  const text = `${error?.message || ''} ${error?.code || ''} ${error?.type || ''}`;
  if (error?.kind === 'empty') return { reason: 'empty', cooldownMs: 10 * MINUTE, global: false };
  if (error?.kind === 'timeout' || error?.kind === 'network') return { reason: 'network', cooldownMs: 2 * MINUTE, global: false };
  if (status === 429) {
    if (QUOTA_WORDS.test(text)) {
      return {
        reason: 'quota',
        cooldownMs: Math.max(5000, nextShanghaiMidnight(at) - at),
        global: GLOBAL_QUOTA_WORDS.test(text),
      };
    }
    const retry = Number(error?.retryAfterMs) || 0;
    return { reason: 'rate_limit', cooldownMs: Math.max(1000, retry || MINUTE), global: false };
  }
  if (status === 402) return { reason: 'quota', cooldownMs: Math.max(5000, nextShanghaiMidnight(at) - at), global: false };
  if (status === 401) return { reason: 'auth', cooldownMs: 5 * MINUTE, global: false };
  if (status === 403) {
    if (QUOTA_WORDS.test(text) || /(点数|积分|points)/i.test(text)) return { reason: 'quota', cooldownMs: 6 * HOUR, global: false };
    return { reason: 'forbidden', cooldownMs: 30 * MINUTE, global: false };
  }
  if (status === 404 || UPSTREAM_WORDS.test(text)) return { reason: 'unavailable', cooldownMs: 30 * MINUTE, global: false };
  if (status >= 500) return { reason: 'upstream', cooldownMs: 5 * MINUTE, global: false };
  if (status === 400 || status === 422) return { reason: 'bad_request', cooldownMs: 5 * MINUTE, global: false };
  return { reason: 'error', cooldownMs: 2 * MINUTE, global: false };
}

/** 给免费模型排序：显式首选优先，其余按「中文友好 / 轻快」启发式排序。 */
export function orderModels(names, prefer = []) {
  const unique = [...new Set((names || []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim()))];
  const present = new Set(unique);
  const preferred = [];
  for (const name of prefer || []) {
    if (present.has(name) && !preferred.includes(name)) preferred.push(name);
  }
  const rest = unique.filter((name) => !preferred.includes(name));
  const score = (name) => {
    const n = name.toLowerCase();
    let s = 0;
    if (/(deepseek|qwen|glm|agnes|u2-|spark|gcmod)/.test(n)) s += 4;
    if (/(flash|lite|mini|auto|solar)/.test(n)) s += 2;
    if (/(small|nano|-xs\b|-xxs\b)/.test(n)) s += 1;
    if (/(vl\b|vision|omni|med\b|radimed|reasoning|thinking|audio|image|embed|tts)/.test(n)) s -= 3;
    return s;
  };
  rest.sort((a, b) => score(b) - score(a));
  return [...preferred, ...rest];
}

export function isFreePricingEntry(item) {
  if (!item || typeof item.model_name !== 'string' || !item.model_name.trim()) return false;
  const ratio = Number(item.model_ratio || 0);
  const price = Number(item.model_price || 0);
  if (!Number.isFinite(ratio) || !Number.isFinite(price) || ratio > 0 || price > 0) return false;
  const groups = Array.isArray(item.enable_groups) ? item.enable_groups : [];
  if (groups.length && !groups.includes('free')) return false;
  const endpoints = Array.isArray(item.supported_endpoint_types) ? item.supported_endpoint_types : [];
  if (endpoints.length && !endpoints.includes('openai')) return false;
  return true;
}

export class FreeModelPool {
  constructor(config, deps = {}) {
    this.config = config;
    this.prefer = Array.isArray(config.preferModels) ? config.preferModels : [];
    this.fallbackModels = Array.isArray(config.fallbackModels) ? config.fallbackModels : [];
    this.refreshMs = Math.max(10000, Number(config.poolRefreshMs) || 300000);
    this.stateFile = String(config.poolStateFile || '');
    this.maxAttempts = Math.max(1, Number(config.poolMaxAttempts) || 8);
    this.deadlineMs = Math.max(5000, Number(config.poolDeadlineMs) || 100000);
    this.attemptTimeoutMs = Math.max(1000, Number(config.attemptTimeoutMs) || 35000);
    this.now = deps.now || Date.now;
    this.fetchImpl = deps.fetchImpl || globalThis.fetch;
    this.logger = deps.logger || console;

    this.models = [];
    this.activeModel = '';
    this.health = {};
    this.lastFetchAt = 0;
    this.lastAttemptAt = 0;
    this.lastRefreshError = '';
    this.usingFallback = false;
    this.inflight = null;
    this.loadState();
  }

  loadState() {
    if (!this.stateFile) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.stateFile, 'utf8'));
      if (raw && typeof raw === 'object') {
        if (typeof raw.activeModel === 'string') this.activeModel = raw.activeModel;
        if (raw.health && typeof raw.health === 'object') {
          const now = this.now();
          for (const [name, h] of Object.entries(raw.health)) {
            if (!h || typeof h !== 'object') continue;
            const until = Number(h.cooldownUntil) || 0;
            // 超过两天的冷却记录没有参考价值，顺手清掉
            if (until && until < now - 2 * DAY) continue;
            this.health[name] = {
              cooldownUntil: until,
              reason: String(h.reason || ''),
              failures: Number(h.failures) || 0,
              lastUsedAt: Number(h.lastUsedAt) || 0,
              successCount: Number(h.successCount) || 0,
              lastStatus: Number(h.lastStatus) || 0,
            };
          }
        }
      }
    } catch {
      /* 状态文件损坏不影响启动 */
    }
  }

  saveState() {
    if (!this.stateFile) return;
    try {
      fs.mkdirSync(path.dirname(this.stateFile), { recursive: true });
      const tmp = `${this.stateFile}.${process.pid}.tmp`;
      const body = JSON.stringify({ activeModel: this.activeModel, health: this.health, updatedAt: this.now() });
      fs.writeFileSync(tmp, body, { mode: 0o600 });
      fs.renameSync(tmp, this.stateFile);
    } catch {
      /* 状态落盘失败不影响回答 */
    }
  }

  async refresh(force = false) {
    const now = this.now();
    if (!force && this.models.length && now - this.lastFetchAt < this.refreshMs) return this.models;
    if (this.inflight) return this.inflight;
    this.lastAttemptAt = now;
    const url = this.config.pricingUrl;
    this.inflight = (async () => {
      if (!url) throw new Error('缺少免费模型定价列表地址');
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(new Error('pricing timeout')), 8000);
      let res;
      try {
        res = await this.fetchImpl(url, { headers: { Accept: 'application/json' }, signal: ac.signal });
      } finally {
        clearTimeout(timer);
      }
      if (!res.ok) throw new Error(`定价接口返回 ${res.status}`);
      const data = await res.json();
      const list = Array.isArray(data) ? data : (Array.isArray(data?.data) ? data.data : []);
      const names = list.filter(isFreePricingEntry).map((x) => x.model_name.trim());
      if (!names.length) throw new Error('定价接口没有返回免费模型');
      this.models = orderModels(names, this.prefer);
      this.usingFallback = false;
      this.lastFetchAt = this.now();
      this.lastRefreshError = '';
      if (this.activeModel && !this.models.includes(this.activeModel)) this.activeModel = '';
      this.saveState();
      return this.models;
    })()
      .catch((err) => {
        this.lastRefreshError = cleanError(err);
        throw err;
      })
      .finally(() => {
        this.inflight = null;
      });
    return this.inflight;
  }

  async ensureModels() {
    const now = this.now();
    if (this.models.length && now - this.lastFetchAt < this.refreshMs) return this.models;
    // 刚失败过且手里没有可用列表时，短时间不要反复打定价接口
    if (!this.models.length && this.lastRefreshError && now - this.lastAttemptAt < 15000) {
      if (this.fallbackModels.length) {
        this.models = orderModels(this.fallbackModels, this.prefer);
        this.usingFallback = true;
        return this.models;
      }
      throw new ModelError('暂时拿不到中转站的免费模型列表，请稍后再试', { kind: 'pricing' });
    }
    try {
      await this.refresh(!this.models.length);
    } catch (err) {
      if (!this.models.length) {
        if (this.fallbackModels.length) {
          this.models = orderModels(this.fallbackModels, this.prefer);
          this.usingFallback = true;
        } else {
          throw new ModelError('暂时拿不到中转站的免费模型列表，请稍后再试', { kind: 'pricing' });
        }
      }
      // 手里有上一次的列表就先用着（stale-while-error），下次 TTL 再刷新
      this.logger?.warn?.(`[学习不通 AI] 刷新免费模型列表失败，沿用现有列表：${this.lastRefreshError}`);
    }
    return this.models;
  }

  availableModels(now = this.now()) {
    return this.models.filter((name) => !(Number(this.health[name]?.cooldownUntil) > now));
  }

  candidates(now = this.now()) {
    const available = this.availableModels(now);
    if (this.activeModel && available.includes(this.activeModel)) {
      return [this.activeModel, ...available.filter((x) => x !== this.activeModel)];
    }
    return available;
  }

  earliestRecovery(now = this.now()) {
    let earliest = 0;
    for (const name of this.models) {
      const until = Number(this.health[name]?.cooldownUntil) || 0;
      if (until > now && (!earliest || until < earliest)) earliest = until;
    }
    return earliest;
  }

  describe() {
    const now = this.now();
    const available = this.availableModels(now);
    return {
      enabled: true,
      total: this.models.length,
      available: available.length,
      cooling: this.models.length - available.length,
      activeModel: this.candidates(now)[0] || '',
      lastRefreshAt: this.lastFetchAt ? new Date(this.lastFetchAt).toISOString() : null,
      refreshFailed: Boolean(this.lastRefreshError),
      usingFallback: this.usingFallback,
    };
  }

  markSuccess(name) {
    const at = this.now();
    const prev = this.health[name] || {};
    this.health[name] = {
      cooldownUntil: 0,
      reason: '',
      failures: 0,
      lastUsedAt: at,
      successCount: (prev.successCount || 0) + 1,
      lastStatus: 200,
    };
    this.activeModel = name;
    this.saveState();
  }

  markFailure(name, err) {
    const at = this.now();
    const info = classifyFailure(err, at);
    const until = at + Math.max(1000, info.cooldownMs);
    if (info.global) {
      for (const m of this.models) {
        const prev = this.health[m] || {};
        this.health[m] = { ...prev, cooldownUntil: until, reason: 'quota', lastUsedAt: at, lastStatus: Number(err?.status) || 0 };
      }
      this.activeModel = '';
    } else {
      const prev = this.health[name] || {};
      this.health[name] = {
        ...prev,
        cooldownUntil: until,
        reason: info.reason,
        failures: (prev.failures || 0) + 1,
        lastUsedAt: at,
        lastStatus: Number(err?.status) || 0,
      };
      if (this.activeModel === name) this.activeModel = '';
    }
    this.saveState();
    return info;
  }

  exhaustedError(now = this.now()) {
    if (!this.models.length) return new ModelError('当前没有可用的免费模型，请稍后再试', { kind: 'exhausted' });
    const recovery = this.earliestRecovery(now);
    const when = recovery ? `，最早约 ${formatShanghaiHHMM(recovery)} 后可重试` : '';
    return new ModelError(`免费模型暂时都在休息（额度用完或刚失败过）${when}，请稍后再试`, { kind: 'exhausted' });
  }

  summaryError(tried, lastErr, now = this.now()) {
    if (lastErr?.kind === 'deadline') return lastErr;
    const recovery = this.earliestRecovery(now);
    const when = recovery ? `，最早约 ${formatShanghaiHHMM(recovery)} 后可重试` : '';
    return new ModelError(`免费模型暂时都不可用（已尝试 ${tried} 个）${when}，请稍后再试`, {
      kind: 'exhausted',
      lastModel: lastErr?.model || '',
    });
  }

  /**
   * 依次尝试候选免费模型。只有拿到第一段正文后才通过 onModel 宣布模型并放行 delta；
   * 在此之前任何失败都静默换下一个模型，用户只会看到最终成功的那个模型在回答。
   */
  async run({ config, messages, signal, onDelta, onUsage, onModel }) {
    if (!config.configured) {
      throw new ModelError('AI 模型尚未配置：请设置 AI_BASE_URL、AI_API_KEY 与 AI_MODEL，或设置 AI_FREE_POOL=1 使用免费模型池，或开启 AI_MOCK=1 使用演示模式');
    }
    await this.ensureModels();
    const list = this.candidates(this.now());
    if (!list.length) throw this.exhaustedError(this.now());

    const limit = Math.min(list.length, this.maxAttempts);
    const startedAt = this.now();
    let tried = 0;
    let lastErr = null;

    for (let i = 0; i < limit; i += 1) {
      const name = list[i];
      if (Number(this.health[name]?.cooldownUntil) > this.now()) continue;
      if (this.now() - startedAt > this.deadlineMs) {
        lastErr = new ModelError('免费模型响应都太慢，请稍后再试', { kind: 'deadline' });
        break;
      }
      tried += 1;
      let content = '';
      let usage = null;
      let emitted = false;
      let announced = false;
      const announce = () => {
        if (announced) return;
        announced = true;
        onModel?.(name, { model: name, switched: tried > 1, attempts: tried });
      };

      try {
        const result = await streamModel({
          config: {
            ...config,
            model: name,
            timeoutMs: Math.max(1000, Number(config.timeoutMs) || 180000),
            firstTokenTimeoutMs: this.attemptTimeoutMs,
          },
          model: name,
          messages,
          signal,
          onDelta: (d) => {
            if (!d) return;
            if (!emitted) {
              content += d;
              if (!content.trim()) return; // 只有空白先攒着，不向用户宣布这个模型
              emitted = true;
              announce();
              onDelta?.(content);
            } else {
              content += d;
              onDelta?.(d);
            }
          },
          onUsage: (u) => {
            usage = u;
            onUsage?.(u);
          },
        });

        if (result.aborted || signal?.aborted) {
          return { content: result.content || content, usage, aborted: true, model: name, attempts: tried };
        }
        const text = String(result.content || content || '').trim();
        if (!text) throw new ModelError('模型返回了空内容', { kind: 'empty', model: name });
        if (!emitted) {
          emitted = true;
          announce();
          onDelta?.(result.content || content);
          content = result.content || content;
        }
        this.markSuccess(name);
        return {
          content: result.content || content,
          usage,
          aborted: false,
          model: name,
          attempts: tried,
          switched: tried > 1,
        };
      } catch (err) {
        if (signal?.aborted || err?.name === 'AbortError') {
          return { content, usage, aborted: true, model: name, attempts: tried };
        }
        const info = this.markFailure(name, err);
        this.logger?.warn?.(`[学习不通 AI] 免费模型 ${name} 暂不可用（${info.reason}），换下一个`);
        lastErr = err;
        if (emitted) {
          // 已经流给用户半截回答，无法悄悄换模型，只能明确告知中断
          throw new ModelError(`回答进行到一半时中断了（${name}）：${cleanError(err)}`, { kind: 'midstream', model: name });
        }
      }
    }

    if (!tried) throw this.exhaustedError(this.now());
    throw this.summaryError(tried, lastErr, this.now());
  }
}