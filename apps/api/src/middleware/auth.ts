import type { Context } from 'hono';
import { createMiddleware } from 'hono/factory';
import { verify } from 'hono/jwt';
import { getDb } from '../db';
import type { AuthEnv, PublicEnv, PushEnv, UserInfo } from '../types';

function headerToken<E extends PublicEnv>(c: Context<E>) {
  const authorization = c.req.header('Authorization');
  if (authorization !== undefined) {
    return authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
  }
  return c.req.header('X-Token');
}

async function sessionUser<E extends PublicEnv>(
  c: Context<E>,
  token?: string,
): Promise<UserInfo | null> {
  if (!token || token.startsWith('wpt_')) return null;
  try {
    const jwtSecret = c.env.JWT_SECRET;
    if (!jwtSecret) {
      console.error('JWT_SECRET is not configured in environment variables!');
      return null;
    }
    const payload = await verify(token, jwtSecret, 'HS256');
    if (
      payload.is_refresh_token ||
      typeof payload.id !== 'string' ||
      typeof payload.username !== 'string' ||
      typeof payload.role !== 'string'
    ) {
      return null;
    }
    return {
      id: payload.id,
      username: payload.username,
      role: payload.role,
    };
  } catch (_err) {
    return null;
  }
}

const unauthorized = { code: 'unauthorized', msg: 'Invalid or missing credentials' } as const;

export const authMiddleware = createMiddleware<AuthEnv>(async (c, next) => {
  const user = await sessionUser(c, headerToken(c));
  if (!user) return c.json(unauthorized, 401);
  c.set('user', user);
  await next();
});

// Attach only an owner ID, never an account role or management privileges.
export const pushAuth = createMiddleware<PushEnv>(async (c, next) => {
  let token = headerToken(c);
  if (
    token === undefined &&
    c.req.method === 'POST' &&
    c.req.header('Content-Type')?.split(';')[0].trim().toLowerCase() === 'application/json'
  ) {
    const body = await c.req.json().catch(() => null);
    if (typeof body?.token === 'string' && body.token.startsWith('wpt_')) token = body.token;
  }
  if (token?.startsWith('wpt_')) {
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
    const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
    const { db } = getDb(c.env.DB);
    const key = await db
      .selectFrom('api_tokens')
      .select(['user_id', 'topic'])
      .where('token_hash', '=', hash)
      .where((eb) =>
        eb.or([eb('expires_at', 'is', null), eb('expires_at', '>', Math.floor(Date.now() / 1000))]),
      )
      .executeTakeFirst();
    if (!key) return c.json(unauthorized, 401);
    if (key.topic !== null && key.topic !== c.req.param('topic')) {
      return c.json({ code: 'forbidden', msg: 'Token is not valid for this topic' } as const, 403);
    }
    c.set('ownerId', key.user_id);
  } else {
    const user = await sessionUser(c, token);
    if (!user) return c.json(unauthorized, 401);
    c.set('ownerId', user.id);
  }
  await next();
});
