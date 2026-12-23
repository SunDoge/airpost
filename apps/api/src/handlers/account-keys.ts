import { sValidator } from '@hono/standard-validator';
import { batch } from '@sundoge/kysely-d1';
import { Hono } from 'hono';
import * as v from 'valibot';
import { getDb } from '../db';
import { authMiddleware } from '../middleware/auth';
import type { AuthEnv } from '../types';
import { verifyPassword } from '../utils/password';

const wrap = v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{80}$/));
const setup = v.object({
  user_id: v.string(),
  password: v.pipe(v.string(), v.nonEmpty()),
  key_id: v.pipe(v.string(), v.uuid()),
  public_key: v.pipe(v.string(), v.maxLength(512)),
  sealed_private: v.pipe(v.string(), v.regex(/^[A-Za-z0-9_-]{100,1024}$/)),
  recovery_wrap: wrap,
});
const invalid = { code: 'invalid_params', msg: '密钥数据无效' } as const;

export const accountKeys = new Hono<AuthEnv>()
  .use(authMiddleware)
  .use(async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  })
  .get('/', async (c) => {
    const { db } = getDb(c.env.DB);
    const uid = c.var.user.id;
    const account = db.selectFrom('account_keys').selectAll().where('user_id', '=', uid);
    const credentials = db
      .selectFrom('passkeys')
      .select(['id', 'master_wrap', 'name', 'rp_id'])
      .where('user_id', '=', uid);
    const [keys, passkeys] = await batch(c.env.DB, [account, credentials]);
    return c.json({
      code: 'ok' as const,
      data: { account: keys.rows[0] ?? null, credentials: passkeys.rows },
    });
  })
  .post(
    '/',
    sValidator('json', setup, (r, c) => {
      if (!r.success) return c.json(invalid, 400);
    }),
    async (c) => {
      const { db } = getDb(c.env.DB);
      const uid = c.var.user.id;
      const { password, ...record } = c.req.valid('json');
      // The client authenticates this ID as additional data when sealing the key.
      if (record.user_id !== uid) return c.json(invalid, 400);
      const user = await db
        .selectFrom('users')
        .select('password_hash')
        .where('id', '=', uid)
        .executeTakeFirstOrThrow();
      if (!(await verifyPassword(password, user.password_hash)))
        return c.json({ code: 'invalid_password', msg: '当前密码不正确' } as const, 403);
      try {
        const jwk = JSON.parse(record.public_key);
        if (
          jwk.d ||
          Object.keys(jwk).some((k) => !['kty', 'crv', 'x', 'y', 'ext', 'key_ops'].includes(k))
        )
          return c.json(invalid, 400);
        const key = await crypto.subtle.importKey(
          'jwk',
          jwk,
          { name: 'ECDH', namedCurve: 'P-256' },
          false,
          [],
        );
        if (key.type !== 'public') return c.json(invalid, 400);
      } catch {
        return c.json(invalid, 400);
      }
      // Create once. Never overwrite an existing account key during concurrent setup.
      const saved = await db
        .insertInto('account_keys')
        .values({ ...record, user_id: uid })
        .onConflict((oc) => oc.doNothing())
        .returning('key_id')
        .executeTakeFirst();
      if (!saved)
        return c.json({ code: 'conflict', msg: '账户已启用同步，请刷新后解锁。' } as const, 409);
      return c.json({ code: 'ok' as const, data: saved });
    },
  )
  .post(
    '/bind',
    sValidator(
      'json',
      v.object({ id: v.string(), key_id: v.pipe(v.string(), v.uuid()), master_wrap: wrap }),
    ),
    async (c) => {
      const { db } = getDb(c.env.DB);
      const uid = c.var.user.id;
      const { id, key_id, master_wrap } = c.req.valid('json');
      const saved = await db
        .updateTable('passkeys')
        .set({ master_wrap })
        .where('user_id', '=', uid)
        .where('id', '=', id)
        .where('master_wrap', 'is', null)
        .where(
          'user_id',
          'in',
          db.selectFrom('account_keys').select('user_id').where('key_id', '=', key_id),
        )
        .returning('id')
        .executeTakeFirst();
      if (!saved) return c.json(invalid, 400);
      return c.json({ code: 'ok' as const, data: saved });
    },
  );
