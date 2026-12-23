import {
  bufferToBase64URLString as encode,
  base64URLStringToBuffer as decode,
} from '@simplewebauthn/browser';
import { client, unwrap } from './api/client';
import { db } from './db';

const routes = client.api['account-keys'];
const auth = (token: string) => ({ headers: { Authorization: `Bearer ${token}` } });
const text = new TextEncoder();
const ecdh = { name: 'ECDH', namedCurve: 'P-256' };
const random = () => crypto.getRandomValues(new Uint8Array(32));
const aes = (bytes: BufferSource) =>
  crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
export const prfInput = () => text.encode('Airpost/account-master/v1');
export type PasskeySecret = { id: string; secret: BufferSource };

export async function loadVault(token: string) {
  const result = await unwrap(routes.$get({}, auth(token)));
  if (result.code !== 'ok') throw new Error('无法读取同步设置，请检查登录状态。');
  return result.data;
}
export type Vault = Awaited<ReturnType<typeof loadVault>>;
type Account = NonNullable<Vault['account']>;
const label = (a: Account, kind: string) =>
  text.encode(JSON.stringify(['airpost/v1', a.user_id, a.key_id, a.public_key, kind]));

async function seal(key: CryptoKey, bytes: ArrayBuffer, additionalData: Uint8Array<ArrayBuffer>) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData },
    key,
    bytes,
  );
  const packed = new Uint8Array(12 + ciphertext.byteLength);
  packed.set(iv);
  packed.set(new Uint8Array(ciphertext), 12);
  return encode(packed.buffer);
}
function open(key: CryptoKey, packed: string, additionalData: Uint8Array<ArrayBuffer>) {
  const bytes = decode(packed);
  return crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData },
    key,
    bytes.slice(12),
  );
}

export const recoveryCode = () => encode(random().buffer);

async function saveLocal(account: Account, master: ArrayBuffer) {
  const bytes = await open(await aes(master), account.sealed_private, label(account, 'private'));
  const privateKey = await crypto.subtle.importKey('pkcs8', bytes, ecdh, false, ['deriveBits']);
  await db.transaction('rw', db.e2eeKeys, db.active, async () => {
    if ((await db.active.get('session'))?.userId !== account.user_id) throw new Error('账户已切换');
    await db.e2eeKeys.put({
      id: `account:${account.user_id}`,
      keyId: account.key_id,
      publicKeyJwk: account.public_key,
      privateKey,
    });
  });
}

export async function setupVault(token: string, userId: string, password: string, code: string) {
  const pair = await crypto.subtle.generateKey(ecdh, true, ['deriveBits']);
  const master = random().buffer;
  const account: Account = {
    user_id: userId,
    key_id: crypto.randomUUID(),
    public_key: JSON.stringify(await crypto.subtle.exportKey('jwk', pair.publicKey)),
    sealed_private: '',
    recovery_wrap: '',
  };
  account.sealed_private = await seal(
    await aes(master),
    await crypto.subtle.exportKey('pkcs8', pair.privateKey),
    label(account, 'private'),
  );
  account.recovery_wrap = await seal(await aes(decode(code)), master, label(account, 'recovery'));
  const result = await unwrap(routes.$post({ json: { ...account, password } }, auth(token)));
  if (!('code' in result) || result.code !== 'ok')
    throw new Error('msg' in result ? result.msg : '启用同步失败');
  await saveLocal(account, master);
}

export async function recover(account: Account, code: string) {
  const master = await open(
    await aes(decode(code.trim())),
    account.recovery_wrap,
    label(account, 'recovery'),
  );
  await saveLocal(account, master);
  return master;
}

export async function unlockLogin(token: string, passkey: PasskeySecret) {
  const { account, credentials } = await loadVault(token);
  const wrap = credentials.find((row) => row.id === passkey.id)?.master_wrap;
  if (!account || !wrap) return;
  const master = await open(await aes(passkey.secret), wrap, label(account, passkey.id));
  await saveLocal(account, master);
}

// This local assertion only derives a wrapping key. It cannot create a server session.
export async function bindPasskey(token: string, account: Account, id: string, code: string) {
  const selected = (await navigator.credentials.get({
    publicKey: {
      challenge: random(),
      userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: decode(id) }],
      extensions: { prf: { eval: { first: prfInput() } } },
    },
  })) as PublicKeyCredential | null;
  const secret = selected?.getClientExtensionResults().prf?.results?.first;
  if (!secret || selected?.id !== id) throw new Error('此通行密钥不支持 PRF，请使用恢复码。');
  const master = await recover(account, code);
  const master_wrap = await seal(await aes(secret), master, label(account, id));
  const result = await unwrap(
    routes.bind.$post({ json: { id, key_id: account.key_id, master_wrap } }, auth(token)),
  );
  if (!('code' in result) || result.code !== 'ok') throw new Error('绑定失败，请刷新后重试。');
}
