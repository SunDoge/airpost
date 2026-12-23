import { sValidator } from '@hono/standard-validator';
import {
  type AuthenticationResponseJSON,
  generateAuthenticationOptions,
  generateRegistrationOptions,
  type RegistrationResponseJSON,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import { isoBase64URL } from '@simplewebauthn/server/helpers';
import { batch } from '@sundoge/kysely-d1';
import { Hono } from 'hono';
import * as v from 'valibot';
import { type Database, getDb } from '../db';
import { authMiddleware } from '../middleware/auth';
import type { AuthEnv, PublicEnv } from '../types';
import { issueTokenPair } from '../utils/jwt';
import { verifyPassword } from '../utils/password';
import { verifyTurnstile } from '../utils/turnstile';

const now = () => Math.floor(Date.now() / 1000);
const invalid = { code: 'invalid_passkey', msg: '通行密钥验证失败或已过期，请重试。' } as const;
const password = v.pipe(v.string(), v.nonEmpty());
const requestId = v.pipe(v.string(), v.uuid());
// Only inspect the credential envelope here. SimpleWebAuthn validates its contents.
const envelope = v.object({ id: v.string(), response: v.object({ clientDataJSON: v.string() }) });
const assertion = v.custom<AuthenticationResponseJSON>((input) => v.is(envelope, input));
const attestation = v.custom<RegistrationResponseJSON>((input) => v.is(envelope, input));

// Use the Worker's own origin. Local development also uses the Vite proxy.
function relyingParty(url: string, origin?: string) {
  const target = new URL(url);
  if (target.hostname === 'localhost' || target.hostname === '127.0.0.1') {
    if (origin === 'http://localhost:5173') return new URL(origin);
    return target;
  }
  if (target.protocol !== 'https:') throw new Error('HTTPS required for passkeys');
  return target;
}

async function remember(d1: D1Database, origin: string, challenge: string, userId: string | null) {
  const id = crypto.randomUUID();
  const { db } = getDb(d1);
  const timestamp = now();
  const cleanup = db.deleteFrom('passkey_challenges').where('expires_at', '<=', timestamp);
  const insert = db.insertInto('passkey_challenges').values({
    id,
    origin,
    challenge,
    user_id: userId,
    expires_at: timestamp + 300,
  });
  await batch(d1, [cleanup, insert]);
  return id;
}

// NULL identifies a discoverable login. Enrollment is bound to the authenticated user.
async function consume(db: Database, id: string, rp: URL, userId: string | null) {
  const row = await db
    .deleteFrom('passkey_challenges')
    .where('id', '=', id)
    .where('origin', '=', rp.origin)
    .where('user_id', userId === null ? 'is' : '=', userId)
    .where('expires_at', '>', now())
    .returning('challenge')
    .executeTakeFirst();
  if (!row) return null;
  return {
    expectedOrigin: rp.origin,
    expectedRPID: rp.hostname,
    expectedChallenge: row.challenge,
    requireUserVerification: true,
  };
}

export const passkeyLogin = new Hono<PublicEnv>()
  .post(
    '/options',
    sValidator('json', v.object({ turnstileToken: v.optional(v.string()) })),
    async (c) => {
      const human = await verifyTurnstile(
        c.req.valid('json').turnstileToken,
        c.env.TURNSTILE_SECRET_KEY,
        c.req.header('CF-Connecting-IP'),
      );
      if (!human)
        return c.json({ code: 'turnstile_failed', msg: '请完成人机验证后重试。' } as const, 400);
      const rp = relyingParty(c.req.url, c.req.header('Origin'));
      const options = await generateAuthenticationOptions({
        rpID: rp.hostname,
        userVerification: 'required',
      });
      const id = await remember(c.env.DB, rp.origin, options.challenge, null);
      return c.json({ code: 'ok' as const, data: { options, id } });
    },
  )
  .post('/verify', sValidator('json', v.object({ requestId, response: assertion })), async (c) => {
    const { db } = getDb(c.env.DB);
    const input = c.req.valid('json');
    const rp = relyingParty(c.req.url, c.req.header('Origin'));
    const expected = await consume(db, input.requestId, rp, null);
    if (!expected) return c.json(invalid, 400);
    const key = await db
      .selectFrom('passkeys')
      .selectAll()
      .where('id', '=', input.response.id)
      .where('rp_id', '=', rp.hostname)
      .executeTakeFirst();
    if (!key || input.response.response.userHandle !== isoBase64URL.fromUTF8String(key.user_id))
      return c.json(invalid, 400);
    const result = await verifyAuthenticationResponse({
      ...expected,
      response: input.response,
      credential: {
        id: key.id,
        publicKey: isoBase64URL.toBuffer(key.public_key),
        counter: key.counter,
      },
    }).catch(() => null);
    if (!result?.verified) return c.json(invalid, 400);
    const user = await db
      .selectFrom('users')
      .select(['id', 'username', 'role', 'created_at'])
      .where('id', '=', key.user_id)
      .executeTakeFirst();
    if (!user) return c.json(invalid, 400);
    const updated = await db
      .updateTable('passkeys')
      .set({ counter: result.authenticationInfo.newCounter, last_used_at: now() })
      .where('id', '=', key.id)
      .where('user_id', '=', user.id)
      .where('counter', '=', key.counter)
      .returning('id')
      .executeTakeFirst();
    if (!updated) return c.json(invalid, 400);
    if (!c.env.JWT_SECRET)
      return c.json({ code: 'configuration_error', msg: '未配置登录密钥' } as const, 500);
    const tokens = await issueTokenPair(
      { id: user.id, username: user.username, role: user.role },
      c.env.JWT_SECRET,
    );
    return c.json({ code: 'ok' as const, data: { user, ...tokens } });
  });

async function confirmPassword(db: Database, id: string, value: string) {
  const user = await db
    .selectFrom('users')
    .select('password_hash')
    .where('id', '=', id)
    .executeTakeFirst();
  return user && verifyPassword(value, user.password_hash);
}
const wrongPassword = { code: 'invalid_password', msg: '当前密码不正确。' } as const;

export const passkeyManagement = new Hono<AuthEnv>()
  .use(async (c, next) => {
    const auth = c.req.header('Authorization');
    if (!auth?.startsWith('Bearer ') || auth.startsWith('Bearer wpt_'))
      return c.json({ code: 'unauthorized', msg: '请先登录。' } as const, 401);
    await next();
  })
  .use(authMiddleware)
  .get('/', async (c) => {
    const { db } = getDb(c.env.DB);
    const data = await db
      .selectFrom('passkeys')
      .select(['id', 'name', 'created_at', 'last_used_at', 'rp_id'])
      .where('user_id', '=', c.get('user').id)
      .orderBy('created_at', 'desc')
      .execute();
    return c.json({ code: 'ok' as const, data });
  })
  .post('/options', sValidator('json', v.object({ password })), async (c) => {
    const { db } = getDb(c.env.DB);
    const user = c.get('user');
    if (!(await confirmPassword(db, user.id, c.req.valid('json').password)))
      return c.json(wrongPassword, 403);
    const rp = relyingParty(c.req.url, c.req.header('Origin'));
    const excludeCredentials = await db
      .selectFrom('passkeys')
      .select('id')
      .where('user_id', '=', user.id)
      .where('rp_id', '=', rp.hostname)
      .execute();
    const options = await generateRegistrationOptions({
      rpName: 'Airpost',
      rpID: rp.hostname,
      userName: user.username,
      userID: Uint8Array.from(new TextEncoder().encode(user.id)),
      excludeCredentials,
      attestationType: 'none',
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    const id = await remember(c.env.DB, rp.origin, options.challenge, user.id);
    return c.json({ code: 'ok' as const, data: { options, id } });
  })
  .post(
    '/verify',
    sValidator(
      'json',
      v.object({
        requestId,
        response: attestation,
        name: v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(80)),
      }),
    ),
    async (c) => {
      const { db } = getDb(c.env.DB);
      const user = c.get('user');
      const input = c.req.valid('json');
      const rp = relyingParty(c.req.url, c.req.header('Origin'));
      const expected = await consume(db, input.requestId, rp, user.id);
      if (!expected) return c.json(invalid, 400);
      const result = await verifyRegistrationResponse({
        ...expected,
        response: input.response,
      }).catch(() => null);
      if (!result?.verified) return c.json(invalid, 400);
      const { credential } = result.registrationInfo;
      const saved = await db
        .insertInto('passkeys')
        .values({
          id: credential.id,
          user_id: user.id,
          rp_id: rp.hostname,
          name: input.name,
          public_key: isoBase64URL.fromBuffer(credential.publicKey),
          counter: credential.counter,
          created_at: now(),
        })
        .onConflict((oc) => oc.column('id').doNothing())
        .returning('id')
        .executeTakeFirst();
      if (!saved) return c.json(invalid, 409);
      return c.json({ code: 'ok' as const, data: saved });
    },
  )
  .post('/remove', sValidator('json', v.object({ password, id: v.string() })), async (c) => {
    const { db } = getDb(c.env.DB);
    const user = c.get('user');
    const input = c.req.valid('json');
    if (!(await confirmPassword(db, user.id, input.password))) return c.json(wrongPassword, 403);
    const removed = await db
      .deleteFrom('passkeys')
      .where('id', '=', input.id)
      .where('user_id', '=', user.id)
      .returning('id')
      .executeTakeFirst();
    if (!removed) return c.json(invalid, 404);
    return c.json({ code: 'ok' as const, data: removed });
  });
