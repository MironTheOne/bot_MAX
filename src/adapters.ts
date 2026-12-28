import { startReply } from './start.js';

export type Reply = { eventId: string; chatId: number; text: string };
const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;
const id = (value: unknown): value is number => Number.isSafeInteger(value);

export function telegramReply(update: unknown): Reply | null {
  if (!record(update) || !id(update.update_id)) throw new Error('Invalid Telegram update');
  const message = update.message;
  if (!record(message) || typeof message.text !== 'string') return null;
  if (!record(message.from) || !record(message.chat) || message.from.is_bot === true) return null;
  if (!id(message.from.id) || !id(message.chat.id)) throw new Error('Invalid Telegram sender');
  const text = startReply(message.text, message.from.id);
  return text ? { eventId: String(update.update_id), chatId: message.chat.id, text } : null;
}

export function maxReply(update: unknown): Reply | null {
  if (!record(update) || typeof update.update_type !== 'string') throw new Error('Invalid MAX update');
  if (update.update_type === 'bot_started') {
    if (!record(update.user) || !id(update.user.user_id) || !id(update.chat_id) || !id(update.timestamp)) {
      throw new Error('Invalid MAX start event');
    }
    return { eventId: `start:${update.chat_id}:${update.timestamp}`, chatId: update.chat_id,
      text: startReply('/start', update.user.user_id)! };
  }
  if (update.update_type !== 'message_created') return null;
  const message = update.message;
  if (!record(message) || !record(message.body) || typeof message.body.text !== 'string') return null;
  if (!record(message.sender) || message.sender.is_bot === true) return null;
  if (!record(message.recipient) || !id(message.recipient.chat_id) || !id(message.sender.user_id)
    || typeof message.body.mid !== 'string') throw new Error('Invalid MAX message');
  const text = startReply(message.body.text, message.sender.user_id);
  return text ? { eventId: message.body.mid, chatId: message.recipient.chat_id, text } : null;
}

export class ApiError extends Error {
  constructor(readonly status: number) { super(`API HTTP ${status}`); }
  get retryable() { return this.status === 429 || this.status >= 500; }
}

export async function api(url: string, token?: string, body?: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(body === undefined ? 40_000 : 15_000),
  });
  if (!response.ok) throw new ApiError(response.status);
  const result: unknown = await response.json();
  if (!record(result) || result.ok === false || result.success === false) throw new Error('API rejected request');
  return result;
}
