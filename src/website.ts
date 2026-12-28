import { parseLeads, type Lead } from './leads.js';

export type WebsiteCredentials = { login: string; password: string };

export async function fetchWebsiteLeads(credentials: WebsiteCredentials): Promise<Lead[]> {
  const authorization = Buffer.from(`${credentials.login}:${credentials.password}`).toString('base64');
  const response = await fetch('https://www.chestnyilombardru.ru/api/admin/leads', {
    headers: { Authorization: `Basic ${authorization}`, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Website API HTTP ${response.status}`);
  return parseLeads(await response.json());
}
