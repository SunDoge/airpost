import { db } from './db';

export function loadRecentNotifications() {
  return db.notifications.orderBy('created_at').reverse().limit(50).toArray();
}

export function saveSentNotification(input: {
  id: string;
  title: string;
  body: string;
  url: string;
  priority: number;
  tags: string;
  topic: string;
  created_at: number;
}) {
  return db.notifications.put(input);
}
