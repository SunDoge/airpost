/// <reference lib="webworker" />
import { decryptMessage } from '@airpost/sdk';
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { db } from './lib/db';
import { displayBody, notificationText } from './lib/message';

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

function showNotification(title: string, options: NotificationOptions = {}) {
  return self.registration.showNotification(title, {
    icon: '/pwa-192x192.png',
    badge: '/notification-badge.png',
    ...options,
  });
}

self.addEventListener('push', (event) => {
  event.waitUntil(handlePush(event).catch(() => showNotification('收到新消息')));
});

async function handlePush(event: PushEvent) {
  const data = event.data?.json();
  const uid = (await db.active.get('session'))?.userId;
  if (!uid || uid !== data?.owner_id) return showNotification('收到新消息');
  let content = data;
  let locked = false;
  if (data.encrypted) {
    try {
      const identity = await db.e2eeKeys.get((data.key_id ? 'account:' : 'device:') + uid);
      if (!identity || identity.keyId !== data.key_id) throw new Error('Key unavailable');
      content = JSON.parse(
        await decryptMessage(
          { v: data.v, key_id: data.key_id, recipients: [data] },
          identity,
          data,
        ),
      );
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
    raw: JSON.stringify(data),
    decryptedJson: data.encrypted && !locked ? JSON.stringify(content) : undefined,
    ...displayBody(content.body, content.summary),
    title: content.title || '通知推送',
    url: content.url || '',
    priority: Number(data.priority) || 3,
    tags: data.tags,
    topic: data.topic || 'default',
    created_at: Number(data.created_at) || Math.floor(Date.now() / 1000),
    expires_at: data.expires_at ?? null,
    e2ee: !!data.encrypted,
    encrypted: locked ? 1 : 0,
  };
  const active = await db.transaction('rw', db.active, db.notifications, async () => {
    if ((await db.active.get('session'))?.userId !== uid) return false;
    await db.notifications.put(record);
    return true;
  });
  if (!active) return showNotification('收到新消息');
  await showNotification(record.title, {
    body: notificationText(record),
    data: { url: record.url },
    tag: record.id,
  });
}

self.addEventListener('notificationclick', (event) => {
  const url = event.notification.data?.url;
  event.notification.close();
  event.waitUntil(openNotification(url));
});

async function openNotification(url: unknown) {
  if (typeof url === 'string' && /^https?:\/\//i.test(url.trim())) {
    try {
      const target = new URL(url.trim());
      // A successful cross-origin open can resolve to null.
      await self.clients.openWindow(target.href);
      return;
    } catch {
      // Invalid or rejected links can still be viewed in Airpost.
    }
  }

  const history = new URL('#history', self.registration.scope);
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  for (const client of windows) {
    const page = new URL(client.url);
    if (
      page.origin !== history.origin ||
      ![history.pathname, new URL('index.html', history).pathname].includes(page.pathname)
    )
      continue;
    try {
      if (!client.focused) await client.focus();
      client.postMessage({ type: 'OPEN_HISTORY' });
      return;
    } catch {
      // The window may have closed since matchAll().
    }
  }
  await self.clients.openWindow(history.href);
}
