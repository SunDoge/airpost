// Run against an empty, disposable local Wrangler database only.
import assert from 'node:assert/strict';
import { createE2EEClient } from '../pkgs/sdk/src/client.ts';
import { decryptMessage, encryptMessage, generateIdentityKeyPair } from '../pkgs/sdk/src/crypto.ts';

const baseUrl = `http://localhost:${Number(process.env.AIRPOST_TEST_PORT || 8796)}`;
async function request(path, token, json, status = 200, method = json ? 'POST' : 'GET') {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}/api/${path}`, {
    method,
    headers,
    body: JSON.stringify(json),
  });
  assert.equal(res.status, status, `${method} ${path.split('?')[0]} returned ${res.status}`);
  const result = await res.json();
  if (json?.token) assert.ok(!JSON.stringify(result).includes(json.token));
  return result.data;
}

const setup = await request('auth/setup-status');
assert.equal(setup.hasUsers, false, 'Use a fresh local --persist-to directory');
const password = crypto.randomUUID();
const {
  token: session,
  refreshToken,
  user,
} = await request('auth/register', null, {
  username: 'tester',
  password,
});
await request('topics', session, { name: 'alerts' });
const { token, id } = await request('auth/token', session, { name: 'default sender' });
const scoped = await request('auth/token', session, { name: 'alerts sender', topic: 'alerts' });
const all = await request('auth/token', session, { name: 'all topics', topic: null });
await request('auth/token', session, { name: 'bad', topic: 'missing' }, 400);
for (const route of [
  'history',
  'devices',
  'devices?topic=default',
  'auth/passkeys',
  'account-keys',
  'auth/tokens',
  'topics',
  'auth/invitations',
]) {
  await request(route, token, undefined, 401);
}
await request('auth/token', token, { name: 'no' }, 401);
await request('auth/passkeys/options', token, { password: 'no' }, 401);
await request('devices/subscribe', token, {}, 401);
await request('push/alerts/keys', token, undefined, 403);
await request('push/alerts', null, { token, body: 'wrong scope' }, 403);
await request('push/default', null, { token: session, body: 'invalid' }, 401);
await request('push/default', refreshToken, { body: 'invalid' }, 401);
await request('push/default?token=wpt_invalid', null, { body: 'missing' }, 401);
await request('push/default', 'invalid', { token, body: 'conflict' }, 401);
await request('push/default', null, { token, body: 123 }, 400);
await request('push/default', null, { token, body: 'json' });
await request('push/alerts', all.token, { body: 'all' });
const sdk = createE2EEClient({ baseUrl, token });
await sdk.send('default', { body: 'ordinary' });
const pair = await generateIdentityKeyPair();
const device = await request('devices/subscribe', session, {
  name: 'private name',
  endpoint: 'https://example.invalid',
  subscription: {},
  topics: 'default',
  e2eePublicKey: pair.publicKeyJwk,
});
assert.deepEqual(await sdk.listDevices('default'), [
  { id: device.id, e2ee_public_key: pair.publicKeyJwk },
]);
const sent = await sdk.sendEncrypted('default', { body: 'private' });
assert.equal(sent.sent, 1);
const history = await request('history', session);
assert.ok(!JSON.stringify(history).includes(token));
const row = history.find((entry) => entry.id === sent.id);
assert.equal(row.encrypted, 1);
const deviceEnvelope = JSON.parse(row.body);
assert.equal(deviceEnvelope.v, 2);
assert.deepEqual(Object.keys(deviceEnvelope.recipients[0]).sort(), ['ct', 'device_id', 'enc']);
await request(
  'push/default',
  token,
  {
    encrypted: true,
    v: 1,
    epk: 'legacy',
    recipients: [{ device_id: device.id, iv: 'legacy', ct: 'legacy' }],
  },
  400,
);
await assert.rejects(decryptMessage({ ...deviceEnvelope, v: 1 }, pair, row), /Unsupported/);
for (const change of [{ topic: 'other' }, { priority: 5 }, { tags: 'changed' }]) {
  await assert.rejects(decryptMessage(deviceEnvelope, pair, { ...row, ...change }), /HPKE/);
}
const decrypted = await decryptMessage(deviceEnvelope, pair, row);
assert.equal(JSON.parse(decrypted).body, 'private');
// Opaque fixtures exercise server ownership, concurrency and delivery only.
const account = await generateIdentityKeyPair();
const both = await encryptMessage(
  'multi',
  [pair, account].map((key) => ({
    deviceId: crypto.randomUUID(),
    publicKeyJwk: key.publicKeyJwk,
  })),
  row,
);
assert.notEqual(both.recipients[0].enc, both.recipients[1].enc);
for (const key of [pair, account]) assert.equal(await decryptMessage(both, key, row), 'multi');
const setupKey = {
  user_id: user.id,
  password,
  key_id: crypto.randomUUID(),
  public_key: account.publicKeyJwk,
  recovery_wrap: 'a'.repeat(80),
  sealed_private: 'b'.repeat(220),
};
await request('account-keys', token, setupKey, 401);
await request('account-keys', session, { ...setupKey, password: 'incorrect' }, 403);
await request('account-keys', session, { ...setupKey, user_id: crypto.randomUUID() }, 400);
await request('account-keys', session, setupKey);
await request('account-keys', session, { ...setupKey, key_id: crypto.randomUUID() }, 409);
assert.deepEqual(await sdk.listDevices('default'), [
  { id: setupKey.key_id, e2ee_public_key: account.publicKeyJwk },
]);
await request('push/default', token, { encrypted: true, ...JSON.parse(row.body) }, 400);
const synced = await sdk.sendEncrypted('default', { body: 'account message' });
const records = await request('history', session);
const syncedRow = records.find((entry) => entry.id === synced.id);
const envelope = JSON.parse(syncedRow.body);
assert.equal(envelope.key_id, setupKey.key_id);
assert.equal(envelope.recipients.length, 1);
assert.equal(
  JSON.parse(await decryptMessage(envelope, account, syncedRow)).body,
  'account message',
);
assert.equal(records.find((entry) => entry.id === sent.id).body, row.body);
await request('topics/alerts', session, undefined, 200, 'DELETE');
await request('topics', session, { name: 'alerts' });
await request('push/alerts/keys', scoped.token, undefined, 401);
await request(`auth/tokens/${id}`, session, undefined, 200, 'DELETE');
await request('push/default', token, { body: 'revoked' }, 401);
console.log('Push authorization and E2EE checks passed');
