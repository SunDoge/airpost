import { sValidator } from '@hono/standard-validator';
import { type BatchQuery, batch } from '@sundoge/kysely-d1';
import { createFactory } from 'hono/factory';
import { getDb } from '../db';
import { listDevicesQuerySchema, renameDeviceSchema, subscribeSchema } from '../schemas';
import type { AuthEnv } from '../types';

const factory = createFactory<AuthEnv>();

// 校验 E2EE 公钥是可导入的 EC P-256 JWK，防止入库脏数据
async function parseE2eePublicKey(jwk: string | undefined): Promise<string | null | undefined> {
  if (jwk === undefined) return undefined;
  if (!jwk) return null;
  try {
    const key = JSON.parse(jwk);
    await crypto.subtle.importKey('jwk', key, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
    return jwk;
  } catch {
    return 'invalid';
  }
}

export const listDevices = factory.createHandlers(
  sValidator('query', listDevicesQuerySchema),
  async (c) => {
    const user = c.var.user;
    const topic = c.req.valid('query').topic;
    const { db } = getDb(c.env.DB);

    let query = db
      .selectFrom('devices')
      .select(['id', 'name', 'endpoint', 'e2ee_public_key', 'created_at', 'last_seen_at'])
      .where('user_id', '=', user.id);

    if (topic) {
      query = query.where((eb) =>
        eb.exists(
          eb
            .selectFrom('device_topics')
            .select('device_id')
            .whereRef('device_topics.device_id', '=', 'devices.id')
            .where('device_topics.topic', '=', topic),
        ),
      );
    }

    const data = await query.orderBy('last_seen_at', 'desc').execute();

    return c.json({ code: 'ok' as const, data });
  },
);

export const subscribeDevice = factory.createHandlers(
  sValidator('json', subscribeSchema),
  async (c) => {
    const user = c.var.user;
    const { db } = getDb(c.env.DB);

    const body = c.req.valid('json') as any;

    const subStr =
      typeof body.subscription === 'string' ? body.subscription : JSON.stringify(body.subscription);

    const topicsArray = (body.topics || 'default')
      .split(',')
      .map((t: string) => t.trim())
      .filter((t: string) => t.length > 0);

    // 校验所有 topic 必须存在于该用户的 user_topics
    const existingTopics = await db
      .selectFrom('user_topics')
      .select('name')
      .where('user_id', '=', user.id)
      .where('name', 'in', topicsArray)
      .execute();

    const existingNames = new Set(existingTopics.map((t) => t.name));
    const unknownTopics = topicsArray.filter((t: string) => !existingNames.has(t));
    if (unknownTopics.length > 0) {
      return c.json(
        { code: 'invalid_params' as const, msg: `Unknown topics: ${unknownTopics.join(', ')}` },
        400,
      );
    }

    // 先查是否已存在（复用旧 ID），否则服务端生成新 UUID
    const endpointOwner = await db
      .selectFrom('devices')
      .select(['id', 'user_id'])
      .where('endpoint', '=', body.endpoint)
      .executeTakeFirst();

    if (endpointOwner && endpointOwner.user_id !== user.id) {
      return c.json(
        {
          code: 'device_already_registered' as const,
          msg: 'This push subscription is already registered to another account',
        },
        409,
      );
    }

    const e2eePublicKey = await parseE2eePublicKey(body.e2eePublicKey);
    if (e2eePublicKey === 'invalid') {
      return c.json(
        { code: 'invalid_params' as const, msg: 'e2eePublicKey must be a valid EC P-256 JWK' },
        400,
      );
    }

    const deviceId = endpointOwner?.id ?? crypto.randomUUID();

    const queries: BatchQuery[] = [];

    if (endpointOwner) {
      queries.push(
        db
          .updateTable('devices')
          .set({
            name: body.name,
            subscription: subStr,
            ...(e2eePublicKey !== undefined ? { e2ee_public_key: e2eePublicKey } : {}),
            last_seen_at: Math.floor(Date.now() / 1000),
          })
          .where('id', '=', deviceId),
      );
    } else {
      queries.push(
        db.insertInto('devices').values({
          id: deviceId,
          user_id: user.id,
          name: body.name,
          endpoint: body.endpoint,
          subscription: subStr,
          e2ee_public_key: e2eePublicKey ?? null,
          last_seen_at: Math.floor(Date.now() / 1000),
        }),
      );
    }

    queries.push(db.deleteFrom('device_topics').where('device_id', '=', deviceId));

    if (topicsArray.length > 0) {
      queries.push(
        db
          .insertInto('device_topics')
          .values(topicsArray.map((topic: string) => ({ device_id: deviceId, topic }))),
      );
    }

    await batch(c.env.DB, queries);

    return c.json({ code: 'ok' as const, data: { id: deviceId } });
  },
);

export const renameDevice = factory.createHandlers(
  sValidator('json', renameDeviceSchema),
  async (c) => {
    const id = c.req.param('id');
    if (!id) {
      return c.json({ code: 'invalid_params' as const, msg: 'ID parameter is required' }, 400);
    }
    const { name } = c.req.valid('json');
    const { db } = getDb(c.env.DB);

    const result = await db
      .updateTable('devices')
      .set({ name })
      .where('id', '=', id)
      .where('user_id', '=', c.var.user.id)
      .executeTakeFirst();

    if (result.numUpdatedRows === 0n) {
      return c.json({ code: 'not_found' as const, msg: 'Device not found' }, 404);
    }

    return c.json({ code: 'ok' as const, data: { id, name } });
  },
);

export const deleteDevice = factory.createHandlers(async (c) => {
  const user = c.var.user;
  const id = c.req.param('id');
  if (!id) {
    return c.json({ code: 'invalid_params' as const, msg: 'ID parameter is required' }, 400);
  }
  const { db } = getDb(c.env.DB);

  await db.deleteFrom('devices').where('id', '=', id).where('user_id', '=', user.id).execute();

  return c.json({ code: 'ok' as const, data: null });
});
