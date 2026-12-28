import type { Pool } from 'pg';
import { leadMessage, type Lead, type LeadSource } from './leads.js';

export async function queueLeadNotifications(pool: Pool, source: LeadSource, leads: Lead[], chatId: number) {
  const sourceId = `website:${source.id}`;
  const latestId = leads.reduce((maximum, lead) => Math.max(maximum, lead.id), 0);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // The first successful scan is a baseline, so existing inquiries are not sent as new.
    const initialized = await client.query(
      'INSERT INTO bot_offsets (platform, position) VALUES ($1,$2) ON CONFLICT DO NOTHING RETURNING position',
      [sourceId, latestId],
    );
    if (initialized.rowCount) {
      await client.query('COMMIT');
      return { initialized: true, queued: 0 };
    }
    const saved = await client.query<{ position: string }>(
      'SELECT position FROM bot_offsets WHERE platform=$1 FOR UPDATE', [sourceId],
    );
    const position = Number(saved.rows[0].position);
    const newLeads = leads.filter(lead => lead.id > position).sort((a, b) => a.id - b.id);
    for (const lead of newLeads) {
      await client.query(
        `INSERT INTO bot_events (platform, event_id, chat_id, reply) VALUES ('telegram',$1,$2,$3)
          ON CONFLICT DO NOTHING`,
        [`${sourceId}:${lead.id}`, chatId, leadMessage(lead, source)],
      );
    }
    // Advance only after all notifications have been stored in the same transaction.
    await client.query('UPDATE bot_offsets SET position=$2 WHERE platform=$1',
      [sourceId, Math.max(position, latestId)]);
    await client.query('COMMIT');
    return { initialized: false, queued: newLeads.length };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}
