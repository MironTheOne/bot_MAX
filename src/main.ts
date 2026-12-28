import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { api, ApiError, maxReply, telegramReply, type Reply } from './adapters.js';
import { readConfig } from './config.js';
import { fetchWebsiteLeads, type WebsiteConnection } from './website.js';
import { queueLeadNotifications } from './lead-notifications.js';

const config = readConfig();
const pool = new pg.Pool({ connectionString: config.databaseUrl, connectionTimeoutMillis: 5000 });
await pool.query(`CREATE TABLE IF NOT EXISTS bot_events (
  platform text NOT NULL, event_id text NOT NULL, chat_id bigint NOT NULL,
  reply text NOT NULL, sent boolean NOT NULL DEFAULT false,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  error_code text,
  PRIMARY KEY (platform, event_id)
);
CREATE TABLE IF NOT EXISTS bot_offsets (platform text PRIMARY KEY, position bigint NOT NULL);`);

async function enqueue(platform: string, reply: Reply | null) {
  if (reply) await pool.query(
    'INSERT INTO bot_events (platform, event_id, chat_id, reply) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
    [platform, reply.eventId, reply.chatId, reply.text]);
}

let stopping = false;
let pollingHealthy = true;
const websiteHealth = new Map(config.leads.map(website => [website.id, false]));
const server = createServer(async (request, response) => {
  try {
    if (request.url === '/health' && request.method === 'GET') {
      await pool.query('SELECT 1');
      const websitesHealthy = [...websiteHealth.values()].every(Boolean);
      response.writeHead(pollingHealthy && websitesHealthy ? 200 : 503).end();
      return;
    }
    if (request.url !== '/webhook/max' || request.method !== 'POST' || !config.maxToken) {
      response.writeHead(404).end();
      return;
    }
    const secret = request.headers['x-max-bot-api-secret'];
    const expected = Buffer.from(config.webhookSecret!);
    if (typeof secret !== 'string' || Buffer.byteLength(secret) !== expected.length
      || !timingSafeEqual(Buffer.from(secret), expected)) {
      response.writeHead(403).end();
      return;
    }
    let body = '';
    for await (const chunk of request) {
      body += chunk.toString();
      if (Buffer.byteLength(body) > 65536) { response.writeHead(413).end(); return; }
    }
    let update: unknown;
    try { update = JSON.parse(body); } catch { response.writeHead(400).end(); return; }
    await enqueue('max', maxReply(update));
    response.writeHead(200).end();
  } catch {
    console.error('Webhook or health request failed');
    response.writeHead(503).end();
  }
});
server.requestTimeout = 20_000;
server.listen(3000, '0.0.0.0');

async function telegramLoop() {
  const base = `https://api.telegram.org/bot${config.telegramToken}`;
  while (!stopping) {
    try {
      const saved = await pool.query('SELECT position FROM bot_offsets WHERE platform=$1', ['telegram']);
      const offset = saved.rows[0]?.position ?? '0';
      const result = await api(`${base}/getUpdates?timeout=30&offset=${offset}&allowed_updates=%5B%22message%22%5D`);
      if (typeof result !== 'object' || result === null || !('result' in result) || !Array.isArray(result.result)) {
        throw new Error('Invalid Telegram response');
      }
      for (const update of result.result) {
        await enqueue('telegram', telegramReply(update));
        await pool.query(`INSERT INTO bot_offsets VALUES ('telegram',$1)
          ON CONFLICT (platform) DO UPDATE SET position=EXCLUDED.position`, [update.update_id + 1]);
      }
      pollingHealthy = true;
    } catch {
      pollingHealthy = false;
      console.error('Telegram polling failed; retrying in 5 seconds');
      await delay(5000);
    }
  }
}

async function sendLoop() {
  while (!stopping) {
    try {
      const pending = await pool.query(`SELECT * FROM bot_events
        WHERE NOT sent AND attempts < 5 AND next_attempt_at <= now()
        ORDER BY next_attempt_at, event_id LIMIT 10`);
      for (const event of pending.rows) {
        try {
          if (event.platform === 'telegram') {
            await api(`https://api.telegram.org/bot${config.telegramToken}/sendMessage`, undefined,
              { chat_id: event.chat_id, text: event.reply });
          } else {
            await api(`https://platform-api2.max.ru/messages?chat_id=${event.chat_id}`, config.maxToken,
              { text: event.reply });
          }
          await pool.query('UPDATE bot_events SET sent=true WHERE platform=$1 AND event_id=$2',
            [event.platform, event.event_id]);
        } catch (error) {
          const attempts = error instanceof ApiError && !error.retryable ? 5 : event.attempts + 1;
          const code = error instanceof ApiError ? `http_${error.status}` : 'delivery_failed';
          await pool.query(`UPDATE bot_events SET attempts=$3, error_code=$4,
            next_attempt_at=now() + make_interval(secs => $5)
            WHERE platform=$1 AND event_id=$2`,
          [event.platform, event.event_id, attempts, code, 5 * 2 ** attempts]);
          console.error(`Reply delivery failed for ${event.platform}: ${code}`);
        }
        await delay(600);
      }
    } catch { console.error('Delivery queue unavailable'); }
    await delay(5000);
  }
}

async function websiteLoop(website: WebsiteConnection) {
  while (!stopping) {
    try {
      const leads = await fetchWebsiteLeads(website);
      const result = await queueLeadNotifications(pool, website, leads, website.chatId);
      websiteHealth.set(website.id, true);
      if (result.initialized) console.log(`${website.id}: existing inquiries skipped`);
      if (result.queued) console.log(`${website.id}: notifications queued: ${result.queued}`);
    } catch {
      websiteHealth.set(website.id, false);
      console.error(`${website.id}: lead synchronization failed; retrying in 15 seconds`);
    }
    await delay(15_000);
  }
}

const workers = [
  sendLoop(),
  ...config.leads.map(website => websiteLoop(website)),
  ...(config.telegramToken ? [telegramLoop()] : []),
];
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  stopping = true;
  server.close();
});
await Promise.all(workers);
await pool.end();
