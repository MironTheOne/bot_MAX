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
  return { databaseUrl: required('DATABASE_URL'), telegramToken, maxToken, webhookSecret };
}
