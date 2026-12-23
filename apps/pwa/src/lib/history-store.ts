import { db, type PushNotification } from './db';

export function loadRecentNotifications(uid: string) {
  return db.transaction('r', db.active, db.notifications, async () => {
    if ((await db.active.get('session'))?.userId !== uid) return [];
    return db.notifications.orderBy('created_at').reverse().limit(50).toArray();
  });
}

export async function replaceNotifications(uid: string, notifications: PushNotification[]) {
  await db.transaction('rw', db.active, db.notifications, async () => {
    if ((await db.active.get('session'))?.userId !== uid) return;
    await db.notifications.clear();
    await db.notifications.bulkPut(notifications);
  });
}
