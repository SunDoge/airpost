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
  expires_at?: number | null;
  format?: string;
  language?: string;
  summary?: string;
  raw?: string;
  decryptedJson?: string;
  e2ee?: boolean;
  encrypted?: number; // 1 表示未能在此设备解密的 E2EE 消息
}

// E2EE 设备身份密钥：私钥（不可导出 CryptoKey）只存在本设备 IndexedDB，永不离开浏览器
export interface E2EEIdentity {
  id: string;
  keyId?: string;
  privateKey: CryptoKey;
  publicKeyJwk: string;
}

class WebPushDatabase extends Dexie {
  notifications!: Table<PushNotification, string>;
  e2eeKeys!: Table<E2EEIdentity, string>;

  pushTokens!: Table<{ id: string; userId: string; token: string }, string>;
  active!: Table<{ id: string; userId: string }, string>;

  constructor() {
    super('WebPushDatabase');
    this.version(1).stores({
      notifications: 'id, topic, created_at, priority',
    });
    this.version(2).stores({
      e2eeKeys: 'id',
    });
    this.version(3)
      .stores({ active: 'id' })
      .upgrade((tx) => tx.table('notifications').clear());
    this.version(4).stores({ pushTokens: 'id, userId' });
  }
}

export const db = new WebPushDatabase();

export async function setActive(userId: string | null) {
  await db.transaction('rw', db.active, db.notifications, db.e2eeKeys, db.pushTokens, async () => {
    const previous = await db.active.get('session');
    if (previous?.userId === userId) return;
    await db.notifications.clear();
    await db.pushTokens.clear();
    if (previous) await db.e2eeKeys.delete(`account:${previous.userId}`);
    if (userId) await db.active.put({ id: 'session', userId });
    else await db.active.clear();
  });
}

export async function rememberPushToken(userId: string, id: string, token: string) {
  return db.transaction('rw', db.active, db.pushTokens, async () => {
    if ((await db.active.get('session'))?.userId !== userId) return false;
    await db.pushTokens.put({ id, userId, token });
    return true;
  });
}
