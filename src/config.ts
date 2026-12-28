function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing configuration: ${name}`);
  return value;
}

export function readConfig() {
  const telegramToken = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const maxToken = process.env.MAX_BOT_TOKEN?.trim();
  if (!telegramToken && !maxToken) throw new Error('Configure at least one bot token');
  const webhookSecret = maxToken ? required('MAX_WEBHOOK_SECRET') : undefined;
  if (webhookSecret && !/^[a-zA-Z0-9_-]{5,256}$/.test(webhookSecret)) {
    throw new Error('Invalid MAX_WEBHOOK_SECRET');
  }
  let leads;
  if (process.env.LEADS_ADMIN_LOGIN || process.env.LEADS_ADMIN_PASSWORD || process.env.LEADS_CHAT_ID) {
    if (!telegramToken) throw new Error('Lead notifications require TELEGRAM_BOT_TOKEN');
    const chatId = Number(required('LEADS_CHAT_ID'));
    if (!Number.isSafeInteger(chatId) || chatId === 0) throw new Error('Invalid LEADS_CHAT_ID');
    leads = { login: required('LEADS_ADMIN_LOGIN'), password: required('LEADS_ADMIN_PASSWORD'), chatId };
  }
  return { databaseUrl: required('DATABASE_URL'), telegramToken, maxToken, webhookSecret, leads };
}
