export type Lead = {
  id: number;
  name: string;
  phone: string;
  email: string;
  region: string;
  source: string;
  createdAt: string;
};

export type LeadSource = { id: string; title: string };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

function text(value: unknown, maximum: number, optional = false): string {
  if (optional && (value === undefined || value === null)) return '';
  if (typeof value !== 'string' || Array.from(value).length > maximum || (!optional && !value.trim())) {
    throw new Error('Invalid lead text field');
  }
  return value.trim();
}

export function parseLeads(value: unknown): Lead[] {
  if (!isRecord(value) || !Array.isArray(value.leads)) throw new Error('Invalid leads response');
  return value.leads.map((row: unknown) => {
    if (!isRecord(row) || typeof row.id !== 'number' || !Number.isSafeInteger(row.id) || row.id <= 0) {
      throw new Error('Invalid lead identifier');
    }
    const createdAt = text(row.created_at, 40);
    if (!Number.isFinite(Date.parse(createdAt))) throw new Error('Invalid lead date');
    return {
      id: row.id,
      name: text(row.name, 80, true),
      phone: text(row.phone, 64, true),
      email: text(row.email, 254, true),
      region: text(row.region, 80),
      source: text(row.source, 80),
      createdAt,
    };
  });
}

const regions: Record<string, string> = {
  moscow: 'Москва и Московская область',
  murmansk: 'Мурманск',
};
const sources: Record<string, string> = {
  callback: 'Обратный звонок',
  coupon: 'Купон для нового клиента',
  question: 'Вопрос',
};
const singleLine = (value: string) => value.replace(/[\r\n\u0000-\u001f\u007f]+/g, ' ');

export function leadMessage(lead: Lead, source: LeadSource): string {
  const date = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(lead.createdAt));
  const lines = [
    `Новая заявка №${lead.id} — ${source.title}`,
    `Тип: ${sources[lead.source] ?? singleLine(lead.source)}`,
    `Имя: ${singleLine(lead.name) || 'Не указано'}`,
  ];
  if (lead.phone) lines.push(`Телефон: ${singleLine(lead.phone)}`);
  if (lead.email) lines.push(`Email: ${singleLine(lead.email)}`);
  lines.push(
    `Регион: ${regions[lead.region] ?? singleLine(lead.region)}`,
    `Дата: ${date} (МСК)`,
  );
  return lines.join('\n');
}
