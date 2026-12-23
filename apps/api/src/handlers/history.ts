import { sValidator } from '@hono/standard-validator';
import { batch } from '@sundoge/kysely-d1';
import { createFactory } from 'hono/factory';
import { sql } from 'kysely';
import * as v from 'valibot';
import { getDb } from '../db';
import type { AuthEnv } from '../types';

const factory = createFactory<AuthEnv>();
const PAGE_SIZE = 50;
const days = v.nullable(v.picklist([7, 30, 90, 180, 365]));
const policy = v.object({ plain_history_days: days, encrypted_history_days: days });

export const getRetention = factory.createHandlers(async (c) => {
  const { db } = getDb(c.env.DB);
  const data = await db
    .selectFrom('users')
    .select(['plain_history_days', 'encrypted_history_days'])
    .where('id', '=', c.var.user.id)
    .executeTakeFirstOrThrow();
  return c.json({ code: 'ok' as const, data });
});

export const setRetention = factory.createHandlers(sValidator('json', policy), async (c) => {
  const { db } = getDb(c.env.DB);
  const uid = c.var.user.id;
  const data = c.req.valid('json');
  const now = Math.floor(Date.now() / 1000);
  // Apply the new policy to live rows only, in the same transaction as the settings.
  const updates = [data.plain_history_days, data.encrypted_history_days].map((value, encrypted) => {
    const expiration = value === null ? null : sql<number>`created_at + ${value * 86400}`;
    return db
      .updateTable('notification_history')
      .set({ expires_at: expiration })
      .where('user_id', '=', uid)
      .where('encrypted', '=', encrypted)
      .where((eb) => eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', now)]))
      .where('expires_at', 'is not', expiration);
  });
  await batch(c.env.DB, [db.updateTable('users').set(data).where('id', '=', uid), ...updates]);
  return c.json({ code: 'ok' as const, data });
});

const querySchema = v.object({
  cursor: v.optional(v.pipe(v.string(), v.regex(/^\d{1,12}:[a-f0-9-]{36}$/i))),
  topic: v.optional(v.string()),
  priority: v.optional(v.pipe(v.string(), v.regex(/^[1-5]$/))),
  since: v.optional(v.pipe(v.string(), v.regex(/^\d{1,12}$/))),
  until: v.optional(v.pipe(v.string(), v.regex(/^\d{1,12}$/))),
  encrypted: v.optional(v.picklist(['0', '1'])),
});

export const listHistory = factory.createHandlers(sValidator('query', querySchema), async (c) => {
  const { db } = getDb(c.env.DB);
  const { cursor, topic, priority, since, until, encrypted } = c.req.valid('query');
  const now = Math.floor(Date.now() / 1000);
  let query = db
    .selectFrom('notification_history')
    .select([
      'id',
      'topic',
      'title',
      'body',
      'url',
      'priority',
      'tags',
      'encrypted',
      'created_at',
      'expires_at',
    ])
    .where('user_id', '=', c.var.user.id)
    .where((eb) => eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', now)]));
  if (cursor) {
    const [time, id] = cursor.split(':');
    query = query.where(sql<boolean>`(created_at, id) < (${Number(time)}, ${id})`);
  }
  if (topic) query = query.where('topic', '=', topic);
  if (priority) query = query.where('priority', '=', Number(priority));
  if (since) query = query.where('created_at', '>=', Number(since));
  if (until) query = query.where('created_at', '<', Number(until));
  if (encrypted) query = query.where('encrypted', '=', Number(encrypted));
  const rows = await query
    .orderBy('created_at', 'desc')
    .orderBy('id', 'desc')
    .limit(PAGE_SIZE + 1)
    .execute();
  const data = rows.slice(0, PAGE_SIZE).map((row) => {
    if (row.encrypted) return row;
    const { body, summary }: { body: unknown; summary?: string } = JSON.parse(row.body);
    return { ...row, body, summary };
  });
  const last = data.at(-1);
  const nextCursor = rows.length > PAGE_SIZE && last ? `${last.created_at}:${last.id}` : null;
  c.header('Cache-Control', 'no-store');
  return c.json({ code: 'ok' as const, data, nextCursor });
});

// Bound work per invocation. Any backlog remains hidden and is picked up the next day.
export async function cleanupHistory(env: CloudflareBindings) {
  const { db } = getDb(env.DB);
  const now = Math.floor(Date.now() / 1000);
  const expired = db
    .selectFrom('notification_history')
    .select('id')
    .where('expires_at', '<=', now)
    .orderBy('expires_at')
    .limit(500);
  for (let i = 0; i < 80; i++) {
    const result = await db
      .deleteFrom('notification_history')
      .where('id', 'in', expired)
      .executeTakeFirst();
    if (Number(result.numDeletedRows) < 500) break;
  }
}
