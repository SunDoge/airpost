import { Aes256Gcm, CipherSuite, DhkemP256HkdfSha256, HkdfSha256 } from '@hpke/core';

// RFC 9180 Base mode. Each recipient gets a fresh single-use context.
const suite = new CipherSuite({
  kem: new DhkemP256HkdfSha256(),
  kdf: new HkdfSha256(),
  aead: new Aes256Gcm(),
});
const utf8 = new TextEncoder();
const info = utf8.encode('airpost/push/v2');
const ECDH_PARAMS = { name: 'ECDH', namedCurve: 'P-256' } as const;

// 86 bytes of aes128gcm header + delimiter and 16-byte authentication tag.
export const PUSH_PAYLOAD_JSON_MAX = 4096 - 103;

export interface HpkeRecipient {
  device_id: string;
  enc: string;
  ct: string;
}

export interface EncryptedEnvelope {
  v: 2;
  key_id?: string;
  recipients: HpkeRecipient[];
}

/** 接收设备及其 E2EE 身份公钥（JWK JSON 字符串） */
export interface RecipientPublicKey {
  deviceId: string;
  publicKeyJwk: string;
}

/** 推送的路由元数据（明文部分，服务端构建每设备 push JSON 时会带上） */
export interface PushMeta {
  topic: string;
  priority: number;
  tags?: string;
}

export interface IdentityKeyPair {
  /** 公钥（JWK JSON 字符串），随设备订阅上报 */
  publicKeyJwk: string;
  /** 不可导出的私钥，仅可用于密钥派生（建议存 IndexedDB） */
  privateKey: CryptoKey;
}

function bytesToB64u(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function b64uToBytes(value: string): Uint8Array<ArrayBuffer> {
  let base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  while (base64.length % 4 !== 0) base64 += '=';
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function deflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function inflate(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** 导入 E2EE 身份公钥（设备订阅上报的 JWK JSON 字符串） */
export function importEcdhPublicKey(publicKeyJwk: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', JSON.parse(publicKeyJwk), ECDH_PARAMS, true, []);
}

/** 生成一对设备身份密钥。私钥不可导出，只能通过 deriveBits 参与解密 */
export async function generateIdentityKeyPair(): Promise<IdentityKeyPair> {
  const pair = await crypto.subtle.generateKey(ECDH_PARAMS, true, ['deriveBits']);
  const publicJwk = await crypto.subtle.exportKey('jwk', pair.publicKey);
  const privateJwk = await crypto.subtle.exportKey('jwk', pair.privateKey);
  const privateKey = await crypto.subtle.importKey('jwk', privateJwk, ECDH_PARAMS, false, [
    'deriveBits',
  ]);
  return { publicKeyJwk: JSON.stringify(publicJwk), privateKey };
}

function aad(meta: PushMeta, id: string) {
  return utf8.encode(JSON.stringify([meta.topic, meta.priority, meta.tags || '', id]));
}

export function estimatePushSize(recipient: HpkeRecipient, meta: PushMeta): number {
  const uuid = '00000000-0000-4000-8000-000000000000';
  return utf8.encode(
    JSON.stringify({
      id: uuid,
      owner_id: uuid,
      key_id: uuid,
      encrypted: true,
      v: 2,
      topic: meta.topic,
      priority: meta.priority,
      tags: meta.tags ?? '',
      created_at: 1700000000,
      expires_at: 253402300799,
      ...recipient,
    }),
  ).length;
}

export function fitsPushLimit(envelope: EncryptedEnvelope, meta: PushMeta): boolean {
  return envelope.recipients.every((r) => estimatePushSize(r, meta) <= PUSH_PAYLOAD_JSON_MAX);
}

export async function encryptMessage(
  payload: string,
  recipients: RecipientPublicKey[],
  meta: PushMeta,
): Promise<EncryptedEnvelope> {
  if (!recipients.length) throw new Error('No HPKE recipients');
  if (!Number.isInteger(meta.priority) || meta.priority < 1 || meta.priority > 5) {
    throw new RangeError('Priority must be an integer from 1 to 5');
  }
  const compressed = await deflate(utf8.encode(payload));
  const encrypted: HpkeRecipient[] = [];
  for (const { deviceId, publicKeyJwk } of recipients) {
    const recipientPublicKey = await importEcdhPublicKey(publicKeyJwk);
    const { enc, ct } = await suite.seal(
      { recipientPublicKey, info },
      compressed,
      aad(meta, deviceId),
    );
    encrypted.push({
      device_id: deviceId,
      enc: bytesToB64u(new Uint8Array(enc)),
      ct: bytesToB64u(new Uint8Array(ct)),
    });
  }
  return { v: 2, recipients: encrypted };
}

// Supply both keys so the library never has to export the private key.
async function open(recipient: HpkeRecipient, recipientKey: CryptoKeyPair, meta: PushMeta) {
  const plain = await suite.open(
    { recipientKey, info, enc: b64uToBytes(recipient.enc) },
    b64uToBytes(recipient.ct),
    aad(meta, recipient.device_id),
  );
  return new TextDecoder().decode(await inflate(new Uint8Array(plain)));
}

export async function decryptMessage(
  envelope: EncryptedEnvelope,
  identity: IdentityKeyPair,
  meta: PushMeta,
): Promise<string> {
  if (envelope.v !== 2) throw new Error('Unsupported Airpost envelope version');
  const pair = {
    privateKey: identity.privateKey,
    publicKey: await importEcdhPublicKey(identity.publicKeyJwk),
  };
  for (const recipient of envelope.recipients) {
    if (envelope.key_id && recipient.device_id !== envelope.key_id) continue;
    try {
      return await open(recipient, pair, meta);
    } catch {
      // Device-mode history can contain ciphertexts for multiple devices.
    }
  }
  throw new Error('HPKE decryption failed');
}
