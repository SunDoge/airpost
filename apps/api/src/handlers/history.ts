import { batch } from '@sundoge/kysely-d1';
import { createFactory } from 'hono/factory';
import { getDb } from '../db';
import type { AuthEnv } from '../types';

const factory = createFactory<AuthEnv>();

const HISTORY_LIMIT = 50;

export const listHistory = factory.createHandlers(async (c) => {
  const now = Math.floor(Date.now() / 1000);
  const { db } = getDb(c.env.DB);

  // Lazy cleanup keeps storage bounded without consuming a Cron Trigger.
  const cleanup = db.deleteFrom('notification_history').where('expires_at', '<=', now);

  const recent = db
    .selectFrom('notification_history')
    .select(['id', 'topic', 'title', 'body', 'url', 'priority', 'tags', 'encrypted', 'created_at'])
    .where('user_id', '=', c.var.user.id)
    .where('expires_at', '>', now)
    .orderBy('created_at', 'desc')
    .limit(HISTORY_LIMIT);
  const [, history] = await batch(c.env.DB, [cleanup, recent]);

  return c.json({ code: 'ok' as const, data: history.rows });
});
