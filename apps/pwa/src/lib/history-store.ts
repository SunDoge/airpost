import { db, type PushNotification } from './db';

export function loadRecentNotifications() {
  return db.notifications.orderBy('created_at').reverse().limit(50).toArray();
}

export async function replaceNotifications(notifications: PushNotification[]) {
  await db.transaction('rw', db.notifications, async () => {
    await db.notifications.clear();
    await db.notifications.bulkPut(notifications);
  });
}
