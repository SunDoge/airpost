/// <reference lib="webworker" />
import { decryptPayload } from '@airpost/sdk';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';

import { db } from './lib/db';

declare let self: ServiceWorkerGlobalScope;

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

// self.__WB_MANIFEST is the default injection point
precacheAndRoute(self.__WB_MANIFEST);

// clean old assets
cleanupOutdatedCaches();

let allowlist: RegExp[] | undefined;
// in dev mode, we disable precaching to avoid caching issues
if (import.meta.env.DEV) allowlist = [/^\/$/];

// to allow work offline
registerRoute(new NavigationRoute(createHandlerBoundToURL('index.html'), { allowlist }));

self.addEventListener('push', (event) => {
  event.waitUntil(handlePush(event).catch(() => self.registration.showNotification('收到新消息')));
});

async function handlePush(event: PushEvent) {
  const data = event.data?.json();
  const uid = (await db.active.get('session'))?.userId;
  if (!uid || uid !== data?.owner_id) return self.registration.showNotification('收到新消息');
  let content = data;
  let locked = false;
  if (data.encrypted) {
    try {
      const identity = await db.e2eeKeys.get((data.key_id ? 'account:' : 'device:') + uid);
      if (!identity || identity.keyId !== data.key_id) throw new Error('Key unavailable');
      content = JSON.parse(await decryptPayload(data, identity.privateKey));
    } catch {
      locked = true;
      content = {
        title: '🔒 加密消息',
        body: data.key_id ? '请在设置中解锁加密消息' : '仅原设备可解密',
      };
    }
  }
  const record = {
    id: data.id || crypto.randomUUID(),
    title: content.title || '通知推送',
    body: content.body || '',
    url: content.url || '',
    priority: Number(data.priority) || 3,
    tags: data.tags,
    topic: data.topic || 'default',
    created_at: Number(data.created_at) || Math.floor(Date.now() / 1000),
    encrypted: locked ? 1 : 0,
  };
  const active = await db.transaction('rw', db.active, db.notifications, async () => {
    if ((await db.active.get('session'))?.userId !== uid) return false;
    await db.notifications.put(record);
    return true;
  });
  if (!active) return self.registration.showNotification('收到新消息');
  await self.registration.showNotification(record.title, {
    body: record.body,
    icon: '/favicon.svg',
    badge: '/favicon.svg',
    data: { url: record.url },
    tag: record.id,
  });
}

// 监听通知点击事件
self.addEventListener('notificationclick', (event) => {
  event.notification.close(); // 点击后自动关闭通知

  const targetUrl = event.notification.data?.url;
  if (!targetUrl) return;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // 如果已经有相同 URL 的页面打开，则直接聚焦
      for (const client of clientList) {
        if (client.url === targetUrl && 'focus' in client) {
          return (client as WindowClient).focus();
        }
      }
      // 否则打开新窗口
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    }),
  );
});
