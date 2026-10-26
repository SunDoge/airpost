import { createFactory } from 'hono/factory';
import { getDb } from '../db';
import type { AuthEnv } from '../types';

const factory = createFactory<AuthEnv>();

const HISTORY_LIMIT = 50;

export const listHistory = factory.createHandlers(async (c) => {
  const now = Math.floor(Date.now() / 1000);
  const { db } = getDb(c.env.DB);

  // Lazy cleanup keeps storage bounded without consuming a Cron Trigger.
  await db.deleteFrom('notification_history').where('expires_at', '<=', now).execute();

  const history = await db
    .selectFrom('notification_history')
    .select(['id', 'topic', 'title', 'body', 'url', 'priority', 'tags', 'encrypted', 'created_at'])
    .where('user_id', '=', c.var.user.id)
    .where('expires_at', '>', now)
    .orderBy('created_at', 'desc')
    .limit(HISTORY_LIMIT)
    .execute();

  return c.json({ code: 'ok' as const, data: history });
});
