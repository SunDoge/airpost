import { generateIdentityKeyPair } from '@webpush-worker/sdk';
import { db } from './db';

/** 确保本机存在 E2EE 身份密钥；已存在时直接复用（密钥与浏览器配置绑定） */
export async function ensureIdentityKey(): Promise<string> {
  const existing = await db.e2eeKeys.get('identity');
  if (existing) return existing.publicKeyJwk;

  const keyPair = await generateIdentityKeyPair();
  await db.e2eeKeys.put({
    id: 'identity',
    privateKey: keyPair.privateKey,
    publicKeyJwk: keyPair.publicKeyJwk,
  });
  return keyPair.publicKeyJwk;
}

/** 获取本机 E2EE 私钥；设备尚未生成密钥时返回 undefined */
export async function getIdentityPrivateKey(): Promise<CryptoKey | undefined> {
  const identity = await db.e2eeKeys.get('identity');
  return identity?.privateKey;
}
