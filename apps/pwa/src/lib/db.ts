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
  id: string;
  keyId?: string;
  privateKey: CryptoKey;
  publicKeyJwk: string;
}

class WebPushDatabase extends Dexie {
  notifications!: Table<PushNotification, string>;
  e2eeKeys!: Table<E2EEIdentity, string>;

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
  }
}

export const db = new WebPushDatabase();

export async function setActive(userId: string | null) {
  await db.transaction('rw', db.active, db.notifications, db.e2eeKeys, async () => {
    const previous = await db.active.get('session');
    if (previous?.userId === userId) return;
    await db.notifications.clear();
    if (previous) await db.e2eeKeys.delete(`account:${previous.userId}`);
    if (userId) await db.active.put({ id: 'session', userId });
    else await db.active.clear();
  });
}
