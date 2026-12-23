import { sValidator } from '@hono/standard-validator';
import { batch } from '@sundoge/kysely-d1';
import { createFactory } from 'hono/factory';
import { sql } from 'kysely';
import { match } from 'ts-pattern';
// @ts-expect-error — no type declarations for this package
import { generatePushHTTPRequest } from 'webpush-webcrypto';
import { type Database, getDb } from '../db';
import { sendSchema } from '../schemas';
import type { PushEnv } from '../types';
import { loadVapidKeys, priorityToUrgency } from '../utils/vapid';

const factory = createFactory<PushEnv>();
// RFC 8291 §4: 86-byte header, delimiter and authentication tag.
const PUSH_PAYLOAD_MAX_BYTES = 4096 - 103;

// Reserve the largest expiration timestamp before committing the message.
const expiryPlaceholder = 253402300799;
function withExpiry(payload: string, expiresAt: number | null) {
  const data = JSON.parse(payload);
  data.expires_at = expiresAt;
  return JSON.stringify(data);
}

function utf8Length(text: string): number {
  return new TextEncoder().encode(text).length;
}

// 异步后台推送通知函数，不阻塞 HTTP 响应
async function sendNotificationsInBackground(
  db: Database,
  targetDevices: Array<{ id: string; name: string; endpoint: string; subscription: string }>,
  keys: any,
  // 每设备一份 payload（加密推送时各不相同），返回 string 表示跳过该设备
  buildPayload: (device: { id: string }) => string | null,
  priority: number,
): Promise<void> {
  const results = await Promise.allSettled(
    targetDevices.map(async (device) => {
      const pushPayload = buildPayload(device);
      if (pushPayload === null) return;

      const sub = JSON.parse(device.subscription);

      const {
        headers,
        body: pushBody,
        endpoint,
      } = await generatePushHTTPRequest({
        applicationServerKeys: keys,
        payload: pushPayload,
        target: {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth },
        },
        adminContact: 'mailto:admin@example.com',
        ttl: 60 * 60 * 24, // 1 day
        urgency: priorityToUrgency(priority),
      });

      const res = await fetch(endpoint, { method: 'POST', headers, body: pushBody });

      await match(res.status)
        .with(200, 201, async () => {
          await db
            .updateTable('devices')
            .set({ last_seen_at: Math.floor(Date.now() / 1000) })
            .where('id', '=', device.id)
            .execute();
        })
        .with(404, 410, async () => {
          // 订阅已失效，清理掉
          await db.deleteFrom('devices').where('id', '=', device.id).execute();
        })
        .otherwise(() => {
          console.error(`Push failed for device "${device.name}": HTTP ${res.status}`);
        });
    }),
  );

  for (const [i, r] of results.entries()) {
    match(r.status)
      .with('rejected', () => {
        console.error(
          `Push error for device "${targetDevices[i].name}":`,
          (r as PromiseRejectedResult).reason,
        );
      })
      .otherwise(() => {});
  }
}

export const listRecipientKeys = factory.createHandlers(async (c) => {
  const { db } = getDb(c.env.DB);
  c.header('Cache-Control', 'no-store');
  // One virtual recipient keeps the original SDK envelope format.
  const account = await db
    .selectFrom('account_keys')
    .select(['key_id as id', 'public_key as e2ee_public_key'])
    .where('user_id', '=', c.var.ownerId)
    .executeTakeFirst();
  if (account) return c.json({ code: 'ok' as const, data: [account] });
  const data = await db
    .selectFrom('devices')
    .innerJoin('device_topics', 'device_topics.device_id', 'devices.id')
    .select(['devices.id', 'devices.e2ee_public_key'])
    .where('devices.user_id', '=', c.var.ownerId)
    .where('device_topics.topic', '=', c.req.param('topic')!)
    .where('devices.e2ee_public_key', 'is not', null)
    .execute();
  return c.json({ code: 'ok' as const, data });
});

// Avoid echoing submitted JSON (including a possible token) in validation errors.
export const sendPush = factory.createHandlers(
  sValidator('json', sendSchema, (result, c) => {
    if (!result.success)
      return c.json({ code: 'invalid_params' as const, msg: 'Invalid push payload' }, 400);
  }),
  async (c) => {
    const ownerId = c.var.ownerId;
    const topic = c.req.param('topic');
    if (!topic) {
      return c.json({ code: 'invalid_params' as const, msg: 'Topic parameter is required' }, 400);
    }
    const body = c.req.valid('json');

    const priority = body.encrypted ? Number(body.priority ?? 3) : Number(body.priority) || 3;
    const tags = Array.isArray(body.tags) ? body.tags.join(',') : body.tags || '';

    const notificationId = crypto.randomUUID();
    const createdAt = Math.floor(Date.now() / 1000);
    const keys = await loadVapidKeys(c.env.VAPID_PUBLIC_KEY, c.env.VAPID_SECRET_KEY);
    const { db } = getDb(c.env.DB);

    // A scalar subquery keeps the policy lookup and insert atomic. NULL means forever.
    const days = body.encrypted ? 'encrypted_history_days' : 'plain_history_days';
    const expiry = db
      .selectFrom('users')
      .select(sql<number | null>`${createdAt} + ${sql.ref(days)} * 86400`.as('expiry'))
      .where('id', '=', ownerId);

    const devices = db
      .selectFrom('devices')
      .innerJoin('device_topics', 'devices.id', 'device_topics.device_id')
      .select(['devices.id', 'devices.name', 'devices.endpoint', 'devices.subscription'])
      .where('devices.user_id', '=', ownerId)
      .where('device_topics.topic', '=', topic);

    // ===== E2EE 加密推送：服务端只见密文，只做归属校验、入库与透传 =====
    if (body.encrypted === true) {
      const { v, recipients } = body;
      if (
        v !== 2 ||
        !recipients?.length ||
        new Set(recipients.map((r) => r.device_id)).size !== recipients.length ||
        !Number.isInteger(priority) ||
        priority < 1 ||
        priority > 5
      ) {
        return c.json(
          {
            code: 'invalid_params' as const,
            msg: 'Expected HPKE v2, unique recipients and priority 1–5',
          },
          400,
        );
      }
      // 拒绝同请求中携带明文字段，防止发送端误把内容泄露给服务器
      if (
        body.title !== undefined ||
        body.body !== undefined ||
        body.url !== undefined ||
        body.summary !== undefined
      ) {
        return c.json(
          {
            code: 'invalid_params' as const,
            msg: 'Plaintext fields (title/body/url/summary) are not allowed in an encrypted push',
          },
          400,
        );
      }

      const accountQuery = db
        .selectFrom('account_keys')
        .select('key_id')
        .where('user_id', '=', ownerId);
      const [targets, accounts] = await batch(c.env.DB, [devices, accountQuery]);
      const targetDevices = targets.rows;
      const account = accounts.rows[0];
      if (account && (recipients.length !== 1 || recipients[0].device_id !== account.key_id)) {
        return c.json(
          { code: 'invalid_params' as const, msg: 'Refresh the account encryption key and retry' },
          400,
        );
      }
      const recipientMap = new Map(recipients.map((r) => [r.device_id, r]));

      // 先构建每设备 payload 并做 4KB 预检，超限在入库前明确拒绝
      const pushPayloads = new Map<string, string>();
      for (const device of targetDevices) {
        const recipient = recipientMap.get(account?.key_id ?? device.id);
        if (!recipient) continue;
        pushPayloads.set(
          device.id,
          JSON.stringify({
            owner_id: ownerId,
            id: notificationId,
            encrypted: true,
            key_id: account?.key_id,
            topic,
            priority,
            tags,
            created_at: createdAt,
            expires_at: expiryPlaceholder,
            v,
            ...recipient,
          }),
        );
      }
      if ([...pushPayloads.values()].some((p) => utf8Length(p) > PUSH_PAYLOAD_MAX_BYTES)) {
        return c.json(
          {
            code: 'payload_too_large' as const,
            msg: 'Push payload exceeds the 4KB Web Push limit',
          },
          400,
        );
      }

      const envelope = JSON.stringify({
        key_id: account?.key_id,
        v,
        recipients,
      });

      const stored = await db
        .insertInto('notification_history')
        .values({
          id: notificationId,
          user_id: ownerId,
          topic,
          title: '',
          body: envelope,
          url: '',
          priority,
          tags,
          encrypted: 1,
          created_at: createdAt,
          expires_at: expiry,
        })
        .returning('expires_at')
        .executeTakeFirstOrThrow();

      const pushableDevices = targetDevices.filter((d) => pushPayloads.has(d.id));

      c.executionCtx.waitUntil(
        sendNotificationsInBackground(
          db,
          pushableDevices,
          keys,
          (device) => withExpiry(pushPayloads.get(device.id)!, stored.expires_at),
          priority,
        ),
      );

      return c.json({
        code: 'ok' as const,
        data: { id: notificationId, sent: pushableDevices.length },
      });
    }

    // ===== 明文推送（原有逻辑） =====
    const title = body.title || '';
    const message = { body: body.body, summary: body.summary };
    if (!body.body) {
      return c.json({ code: 'invalid_params' as const, msg: 'body is required' }, 400);
    }
    const url = body.url || '';

    const pushPayload = JSON.stringify({
      owner_id: ownerId,
      id: notificationId,
      title,
      ...message,
      url,
      priority,
      tags,
      topic,
      created_at: createdAt,
      expires_at: expiryPlaceholder,
    });
    if (utf8Length(pushPayload) > PUSH_PAYLOAD_MAX_BYTES) {
      return c.json(
        { code: 'payload_too_large' as const, msg: 'Push payload exceeds the 4KB Web Push limit' },
        400,
      );
    }

    const storeHistory = db
      .insertInto('notification_history')
      .values({
        id: notificationId,
        user_id: ownerId,
        topic,
        title,
        body: JSON.stringify(message),
        url,
        priority,
        tags,
        created_at: createdAt,
        expires_at: expiry,
      })
      .returning('expires_at');
    const [targets, stored] = await batch(c.env.DB, [devices, storeHistory]);
    const timedPayload = withExpiry(pushPayload, stored.rows[0].expires_at);
    const targetDevices = targets.rows;

    // 推送在后台执行，不阻塞响应
    c.executionCtx.waitUntil(
      sendNotificationsInBackground(db, targetDevices, keys, () => timedPayload, priority),
    );

    return c.json({
      code: 'ok' as const,
      data: { id: notificationId, sent: targetDevices.length },
    });
  },
);
