import type { MessageBody } from '@airpost/shared';

export type { JsonValue, MessageBody } from '@airpost/shared';

import { type EncryptedEnvelope, encryptMessage, fitsPushLimit } from './crypto.ts';

/** 服务端返回的设备记录（仅列出与发送相关的字段） */
export interface DeviceInfo {
  id: string;
  name?: string;
  /** E2EE 身份公钥（JWK JSON 字符串），未注册密钥的设备为 null */
  e2ee_public_key: string | null;
}

export interface PushMessage {
  summary?: string;
  title?: string;
  body: MessageBody;
  url?: string;
  priority?: number;
  tags?: string[] | string;
}

export interface SendResult {
  id: string;
  sent: number;
}

export interface E2EEClientOptions {
  /** API 根地址，如 https://push.example.com */
  baseUrl: string;
  /** API Token（wpt_ 开头）或会话 JWT */
  token: string;
}

export interface E2EEClient {
  /** 传入主题获取加密收件人 ID 和公钥。完整设备列表仅登录会话可用。 */
  listDevices(topic?: string): Promise<DeviceInfo[]>;
  /** 发送明文推送（服务端可见内容） */
  send(topic: string, message: PushMessage): Promise<SendResult>;
  /** 发送端到端加密推送：内容在本地加密，服务端只见密文 */
  sendEncrypted(topic: string, message: PushMessage): Promise<SendResult>;
}

async function requestJson(
  options: E2EEClientOptions,
  path: string,
  init?: RequestInit,
): Promise<any> {
  const res = await fetch(`${options.baseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${options.token}`,
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });
  const json: any = await res.json().catch(() => null);
  if (json?.code !== 'ok') {
    throw new Error(json?.msg || `Request failed: HTTP ${res.status}`);
  }
  return json.data;
}

export function createE2EEClient(options: E2EEClientOptions): E2EEClient {
  return {
    listDevices(topic) {
      if (topic) return requestJson(options, `/api/push/${encodeURIComponent(topic)}/keys`);
      return requestJson(options, '/api/devices');
    },

    async send(topic: string, message: PushMessage) {
      return requestJson(options, `/api/push/${encodeURIComponent(topic)}`, {
        method: 'POST',
        body: JSON.stringify({
          title: message.title,
          body: message.body,
          summary: message.summary,
          url: message.url,
          priority: message.priority,
          tags: message.tags,
        }),
      });
    },

    async sendEncrypted(topic: string, message: PushMessage) {
      const devices = await this.listDevices(topic);
      const recipients = devices
        .filter((d) => d.e2ee_public_key)
        .map((d) => ({ deviceId: d.id, publicKeyJwk: d.e2ee_public_key as string }));
      if (recipients.length === 0) {
        throw new Error(
          'No devices with an E2EE public key subscribed to this topic. Re-register the device to generate a key.',
        );
      }

      const payload = JSON.stringify({
        title: message.title || '',
        body: message.body,
        summary: message.summary,
        url: message.url || '',
      });
      const tags = Array.isArray(message.tags) ? message.tags.join(',') : message.tags;
      const meta = { topic, priority: message.priority ?? 3, tags };
      const envelope: EncryptedEnvelope = await encryptMessage(payload, recipients, meta);

      // RFC 8291 推送 body ≤ 4096 字节，超限发送前直接报错而不是静默失败
      if (!fitsPushLimit(envelope, meta)) {
        throw new Error(
          'Encrypted message exceeds the 4KB Web Push size limit. Shorten the message body.',
        );
      }

      return requestJson(options, `/api/push/${encodeURIComponent(topic)}`, {
        method: 'POST',
        body: JSON.stringify({
          encrypted: true,
          ...envelope,
          priority: message.priority,
          tags,
        }),
      });
    },
  };
}
