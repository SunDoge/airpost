/// <reference path="../worker-configuration.d.ts" />

import { Hono } from 'hono';
import { accountKeys } from './handlers/account-keys';
// Import all handlers
import * as deviceHandler from './handlers/device';
import * as historyHandler from './handlers/history';
import * as invitationsHandler from './handlers/invitations';
import { passkeyLogin, passkeyManagement } from './handlers/passkeys';
import * as pushHandler from './handlers/push';
import * as sessionHandler from './handlers/session';
import * as tokensHandler from './handlers/tokens';
import * as topicsHandler from './handlers/topics';
import * as vapidHandler from './handlers/vapid';
import { authMiddleware, pushAuth } from './middleware/auth';
import type { AuthEnv, PublicEnv, PushEnv } from './types';

const app = new Hono<PublicEnv>();

app.onError((err, c) => {
  console.error('[Unhandled Error]', err);
  return c.json(
    {
      code: 'internal_server_error' as const,
      msg: 'Internal server error',
    },
    500,
  );
});

// Auth session routes (Public)
const sessionRouter = new Hono<PublicEnv>()
  .get('/setup-status', ...sessionHandler.getSetupStatus)
  .post('/register', ...sessionHandler.registerUser)
  .post('/login', ...sessionHandler.loginUser)
  .post('/refresh', ...sessionHandler.refreshToken);

// Auth tokens / invitations routes (Private)
const authRouter = new Hono<AuthEnv>()
  .use(authMiddleware)
  .post('/token', ...tokensHandler.createToken)
  .get('/tokens', ...tokensHandler.listTokens)
  .delete('/tokens/:id', ...tokensHandler.revokeToken)
  .post('/invitations', ...invitationsHandler.createInvitation)
  .get('/invitations', ...invitationsHandler.listInvitations)
  .delete('/invitations/:code', ...invitationsHandler.revokeInvitation);

// Device routes (Private)
const deviceRouter = new Hono<AuthEnv>()
  .use(authMiddleware)
  .get('/', ...deviceHandler.listDevices)
  .post('/subscribe', ...deviceHandler.subscribeDevice)
  .patch('/:id', ...deviceHandler.renameDevice)
  .delete('/:id', ...deviceHandler.deleteDevice);

// Push routes (Private)
const pushRouter = new Hono<PushEnv>()
  .get('/:topic/keys', pushAuth, ...pushHandler.listRecipientKeys)
  .post('/:topic', pushAuth, ...pushHandler.sendPush);

const historyRouter = new Hono<AuthEnv>()
  .use(authMiddleware)
  .get('/retention', ...historyHandler.getRetention)
  .put('/retention', ...historyHandler.setRetention)
  .get('/', ...historyHandler.listHistory);

// Topic routes (Private)
const topicsRouter = new Hono<AuthEnv>()
  .use(authMiddleware)
  .get('/', ...topicsHandler.listTopics)
  .post('/', ...topicsHandler.createTopic)
  .delete('/:name', ...topicsHandler.deleteTopic);

const routes = app
  .get('/api/vapid', ...vapidHandler.getVapidPublicKey)
  .route('/api/account-keys', accountKeys)
  .route('/api/auth/passkey', passkeyLogin)
  .route('/api/auth/passkeys', passkeyManagement)
  .route('/api/auth', sessionRouter)
  .route('/api/auth', authRouter)
  .route('/api/devices', deviceRouter)
  .route('/api/history', historyRouter)
  .route('/api/push', pushRouter)
  .route('/api/topics', topicsRouter);

export type AppType = typeof routes;
export default {
  fetch: app.fetch,
  async scheduled(_event: ScheduledController, env: CloudflareBindings) {
    await historyHandler.cleanupHistory(env);
  },
};
