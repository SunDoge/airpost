/// <reference lib="webworker" />
import { decryptPayload } from '@webpush-worker/sdk';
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

// 展示通知并写入 Dexie 本地历史
async function showAndSave(record: {
  title: string;
  body: string;
  url?: string;
  priority: number;
  tags?: string;
  topic: string;
  id: string;
  created_at: number;
  encrypted?: number;
}): Promise<void> {
  const savePromise = db.notifications
    .put({
      id: record.id,
      title: record.title,
      body: record.body,
      url: record.url || '',
      priority: record.priority,
      tags: record.tags || '',
      topic: record.topic,
      created_at: record.created_at,
      ...(record.encrypted ? { encrypted: record.encrypted } : {}),
    })
    .catch((err) => console.error('Failed to save push to Dexie:', err));

  await Promise.all([
    self.registration.showNotification(record.title, {
      body: record.body,
      icon: '/favicon.svg',
      badge: '/favicon.svg',
      data: {
        url: record.url || '',
      },
      tag: record.id,
    }),
    savePromise,
  ]);
}

// 监听 Push 推送事件
self.addEventListener('push', (event) => {
  if (!event.data) return;

  try {
    const data = event.data.json();

    // ===== E2EE 加密推送：用本机私钥解密后展示 =====
    if (data.encrypted === true) {
      event.waitUntil(
        (async () => {
          try {
            const identity = await db.e2eeKeys.get('identity');
            if (!identity) {
              throw new Error('No E2EE identity key on this device');
            }
            const payload = await decryptPayload(
              { epk: data.epk, iv: data.iv, ct: data.ct },
              identity.privateKey,
            );
            const content = JSON.parse(payload) as {
              title?: string;
              body?: string;
              url?: string;
            };

            await showAndSave({
              id: data.id || crypto.randomUUID(),
              title: content.title || '通知推送',
              body: content.body || '',
              url: content.url || '',
              priority: Number(data.priority) || 3,
              tags: data.tags,
              topic: data.topic || 'default',
              created_at: Number(data.created_at) || Math.floor(Date.now() / 1000),
            });
          } catch (err) {
            console.error('解密 E2EE 推送失败:', err);
            await showAndSave({
              id: data.id || crypto.randomUUID(),
              title: '🔒 加密消息',
              body: '此设备无法解密该消息（密钥不匹配或未生成）',
              priority: Number(data.priority) || 3,
              tags: data.tags,
              topic: data.topic || 'default',
              created_at: Number(data.created_at) || Math.floor(Date.now() / 1000),
              encrypted: 1,
            });
          }
        })(),
      );
      return;
    }

    const title = data.title || '通知推送';

    event.waitUntil(
      showAndSave({
        id: data.id || crypto.randomUUID(),
        title,
        body: data.body || '',
        url: data.url || '',
        priority: Number(data.priority) || 3,
        tags: data.tags,
        topic: data.topic || 'default',
        created_at: Number(data.created_at) || Math.floor(Date.now() / 1000),
      }),
    );
  } catch (err) {
    console.error('解析推送数据失败，展示后备文本:', err);
    const text = event.data.text();
    const fallbackId = crypto.randomUUID();

    const savePromise = db.notifications
      .put({
        id: fallbackId,
        title: '收到新消息',
        body: text,
        priority: 3,
        topic: 'default',
        created_at: Math.floor(Date.now() / 1000),
      })
      .catch((e) => console.error('Failed to save fallback push to Dexie:', e));

    event.waitUntil(
      Promise.all([
        self.registration.showNotification('收到新消息', {
          body: text,
          icon: '/favicon.svg',
          badge: '/favicon.svg',
        }),
        savePromise,
      ]),
    );
  }
});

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
