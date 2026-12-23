import Dexie, { type Table } from 'dexie';

export interface PushNotification {
  id: string; // The UUID from the server/push payload
  title?: string;
  body: string;
  url?: string;
  priority: number;
  tags?: string;
  topic: string;
  created_at: number; // Unix timestamp in seconds
  encrypted?: number; // 1 表示未能在此设备解密的 E2EE 消息
}

// E2EE 设备身份密钥：私钥（不可导出 CryptoKey）只存在本设备 IndexedDB，永不离开浏览器
export interface E2EEIdentity {
  id: 'identity';
  privateKey: CryptoKey;
  publicKeyJwk: string;
}

class WebPushDatabase extends Dexie {
  notifications!: Table<PushNotification, string>;
  e2eeKeys!: Table<E2EEIdentity, string>;

  constructor() {
    super('WebPushDatabase');
    this.version(1).stores({
      notifications: 'id, topic, created_at, priority',
    });
    this.version(2).stores({
      e2eeKeys: 'id',
    });
  }
}

export const db = new WebPushDatabase();
