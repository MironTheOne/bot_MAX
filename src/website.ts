import { parseLeads, type Lead, type LeadSource } from './leads.js';

export const websites = {
  lombard: {
    id: 'chestnyilombardru',
    title: 'Честный ломбард',
    apiUrl: 'https://www.chestnyilombardru.ru/api/admin/leads',
  },
  skupka: {
    id: 'chestnaya-skypka',
    title: 'Честная скупка',
    apiUrl: 'https://chestnaya-skypka.ru/api/admin/leads',
  },
};

export type WebsiteConnection = LeadSource & {
  apiUrl: string;
  login: string;
  password: string;
  chatId: number;
};

export async function fetchWebsiteLeads(website: WebsiteConnection): Promise<Lead[]> {
  const authorization = Buffer.from(`${website.login}:${website.password}`).toString('base64');
  const response = await fetch(website.apiUrl, {
    headers: { Authorization: `Basic ${authorization}`, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Website API HTTP ${response.status}`);
  return parseLeads(await response.json());
}
