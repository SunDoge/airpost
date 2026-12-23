import { generateIdentityKeyPair } from '@airpost/sdk';
import { db } from './db';

/** 确保本机存在 E2EE 身份密钥；已存在时直接复用（密钥与浏览器配置绑定） */
export async function ensureIdentityKey(userId: string): Promise<string> {
  const existing = await db.e2eeKeys.get(`device:${userId}`);
  if (existing) return existing.publicKeyJwk;

  const keyPair = await generateIdentityKeyPair();
  await db.e2eeKeys.put({
    id: `device:${userId}`,
    privateKey: keyPair.privateKey,
    publicKeyJwk: keyPair.publicKeyJwk,
  });
  return keyPair.publicKeyJwk;
}

export async function claimLegacyKey(
  userId: string,
  devices: { e2ee_public_key?: string | null }[],
) {
  await db.transaction('rw', db.e2eeKeys, async () => {
    const key = await db.e2eeKeys.get('identity');
    if (!key || !devices.some((d) => d.e2ee_public_key === key.publicKeyJwk)) return;
    const id = `device:${userId}`;
    if (!(await db.e2eeKeys.get(id))) await db.e2eeKeys.put({ ...key, id });
  });
}
