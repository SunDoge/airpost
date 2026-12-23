/**
 * Airpost E2EE 加密核心。
 *
 * 协议（v1）：ecdh-p256 + hkdf-sha256 + deflate + aes-256-gcm
 * - 默认按设备加密，启用账户同步后每个账户使用一对 ECDH P-256 密钥
 * - 发送方为每条消息生成一个临时密钥对 epk，对每个接收设备：
 *     shared = ECDH(epk_priv, device_pub)
 *     key    = HKDF-SHA256(shared, salt=empty, info='webpush-worker/e2ee/v1')
 *
 * HKDF info 保留旧项目标识，以兼容改名前生成的密文。
 *     ct     = AES-256-GCM(key, iv, deflate(payload))
 * - payload 是 JSON.stringify({ title, body, url })，服务端全程只见密文
 * - 明文先 deflate 压缩再加密（compress-then-encrypt），以适配 RFC 8291
 *   的 4096 字节推送大小上限
 */

const HKDF_INFO = new TextEncoder().encode('webpush-worker/e2ee/v1');
const ECDH_PARAMS = { name: 'ECDH', namedCurve: 'P-256' } as const;

/**
 * RFC 8291 限制加密后的推送 body ≤ 4096 字节，aes128gcm 外层封装占 36 字节
 * （16B salt + 4B rs + 16B tag），因此应用层 JSON 最多 4060 字节。
 */
export const PUSH_PAYLOAD_JSON_MAX = 4096 - 36;

/** 加密信封格式，随明文元数据一起提交给服务端，也会原样存入云端历史 */
export interface EncryptedEnvelope {
  key_id?: string;
  v: 1;
  alg: 'ecdh-p256+hkdf-sha256+aes-256-gcm+deflate';
  /** 临时公钥（65 字节未压缩点的 base64url），所有 recipients 共用 */
  epk: string;
  /** 每个接收公钥一份密文（base64url 编码） */
  recipients: Array<{ device_id: string; iv: string; ct: string }>;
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

/** 导入临时公钥（65 字节未压缩点的 base64url） */
function importEcdhPoint(epk: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', b64uToBytes(epk), ECDH_PARAMS, true, []);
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

async function deriveAesKey(privateKey: CryptoKey, publicKey: CryptoKey): Promise<CryptoKey> {
  const shared = await crypto.subtle.deriveBits(
    { name: 'ECDH', public: publicKey },
    privateKey,
    256,
  );
  const hkdfKey = await crypto.subtle.importKey('raw', shared, 'HKDF', false, ['deriveBits']);
  const keyBits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(0), info: HKDF_INFO },
    hkdfKey,
    256,
  );
  return crypto.subtle.importKey('raw', keyBits, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

/**
 * 镜像服务端为每台设备构建的推送 JSON（外层还会再套一层 RFC 8291 加密），
 * 估算其 UTF-8 字节大小，用于发送前的 4096 字节上限预检。
 */
export function estimatePushSize(
  epk: string,
  recipient: { iv: string; ct: string },
  meta: PushMeta,
): number {
  const json = JSON.stringify({
    id: '00000000-0000-4000-8000-000000000000',
    owner_id: '00000000-0000-4000-8000-000000000000',
    // 为账户同步模式预留 key_id 字段。
    key_id: '00000000-0000-4000-8000-000000000000',
    encrypted: true,
    topic: meta.topic,
    priority: meta.priority,
    tags: meta.tags ?? '',
    created_at: 1700000000,
    epk,
    iv: recipient.iv,
    ct: recipient.ct,
  });
  return new TextEncoder().encode(json).length;
}

/** 加密信封是否可以直接走实时推送（任一 recipient 超限即 false） */
export function fitsPushLimit(envelope: EncryptedEnvelope, meta: PushMeta): boolean {
  return envelope.recipients.every(
    (r) => estimatePushSize(envelope.epk, r, meta) <= PUSH_PAYLOAD_JSON_MAX,
  );
}

/**
 * 为一组接收设备加密 payload（任意字符串，通常是 JSON.stringify({ title, body, url })）。
 * 返回的信封可整体提交给 POST /api/push/:topic（encrypted: true）。
 */
export async function encryptMessage(
  payload: string,
  recipients: Array<RecipientPublicKey>,
): Promise<EncryptedEnvelope> {
  if (recipients.length === 0) {
    throw new Error('encryptMessage requires at least one recipient');
  }

  const eph = await crypto.subtle.generateKey(ECDH_PARAMS, true, ['deriveBits']);
  const rawEpk = new Uint8Array(await crypto.subtle.exportKey('raw', eph.publicKey));

  const encrypted: EncryptedEnvelope['recipients'] = [];
  for (const recipient of recipients) {
    const devicePub = await importEcdhPublicKey(recipient.publicKeyJwk);
    const aesKey = await deriveAesKey(eph.privateKey, devicePub);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      await deflate(new TextEncoder().encode(payload)),
    );
    encrypted.push({
      device_id: recipient.deviceId,
      iv: bytesToB64u(iv),
      ct: bytesToB64u(new Uint8Array(ct)),
    });
  }

  return {
    v: 1,
    alg: 'ecdh-p256+hkdf-sha256+aes-256-gcm+deflate',
    epk: bytesToB64u(rawEpk),
    recipients: encrypted,
  };
}

/**
 * 解密单份密文（epk 为消息级临时公钥，iv/ct 来自某个 recipient）。
 * 私钥不匹配时抛出异常（GCM 校验失败）。
 */
export async function decryptPayload(
  recipient: { epk: string; iv: string; ct: string },
  privateKey: CryptoKey,
): Promise<string> {
  const ephPub = await importEcdhPoint(recipient.epk);
  const aesKey = await deriveAesKey(privateKey, ephPub);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64uToBytes(recipient.iv) },
    aesKey,
    b64uToBytes(recipient.ct),
  );
  return new TextDecoder().decode(await inflate(new Uint8Array(plain)));
}

/**
 * 解密整个信封：遍历 recipients，用本设备私钥逐一尝试（GCM 校验天然区分对错）。
 * 可传 deviceId 直接定位，省去逐个试错。
 */
export async function decryptMessage(
  envelope: EncryptedEnvelope,
  privateKey: CryptoKey,
  deviceId?: string,
): Promise<string> {
  const candidates = deviceId
    ? envelope.recipients.filter((r) => r.device_id === deviceId)
    : envelope.recipients;
  for (const recipient of candidates) {
    try {
      return await decryptPayload(
        { epk: envelope.epk, iv: recipient.iv, ct: recipient.ct },
        privateKey,
      );
    } catch {
      // 密钥不匹配，尝试下一个 recipient
    }
  }
  throw new Error('No matching recipient: decryption failed');
}
