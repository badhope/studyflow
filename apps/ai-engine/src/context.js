/**
 * 输入与上下文规整：所有不可信输入在进入模型或演示网关前统一收敛。
 */

export const MAX_MESSAGE_CHARS = 4000;
export const MAX_CONTEXT_CHARS = 14000;
export const MAX_HISTORY_MESSAGES = 20;
export const MAX_HISTORY_CHARS = 4000;

export class InputError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InputError';
    this.status = 400;
  }
}

export function normalizeMessage(value) {
  if (typeof value !== 'string') throw new InputError('提问内容必须是文本');
  const message = value.trim();
  if (!message) throw new InputError('请输入问题');
  if (message.length > MAX_MESSAGE_CHARS) throw new InputError(`单条提问请控制在 ${MAX_MESSAGE_CHARS} 字以内`);
  return message;
}

export function normalizeContext(value) {
  if (typeof value !== 'string') return '';
  const text = value.replace(/\r\n/g, '\n').trim();
  if (!text) return '';
  return text.length > MAX_CONTEXT_CHARS ? text.slice(0, MAX_CONTEXT_CHARS) : text;
}

export function normalizeHistory(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') continue;
    const role = item.role === 'assistant' ? 'assistant' : item.role === 'user' ? 'user' : null;
    if (!role) continue;
    const content = typeof item.content === 'string' ? item.content.trim() : '';
    if (!content) continue;
    out.push({ role, content: content.slice(0, MAX_HISTORY_CHARS) });
  }
  return out.slice(-MAX_HISTORY_MESSAGES);
}

/**
 * 组装 OpenAI 兼容 messages：系统提示（含平台数据）+ 历史 + 本轮提问。
 */
export function buildMessages({ systemMessage, history, message }) {
  return [
    { role: 'system', content: systemMessage },
    ...history,
    { role: 'user', content: message },
  ];
}