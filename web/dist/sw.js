'use strict';

const cacheName = 'echome-breeze-community-local-v1';
const allowed = new Set(['/offline.html','/pwa.css','/placeholder.svg','/placeholder.svg','/placeholder.svg','/placeholder.svg']);
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data?.json() || {}; } catch {}
  event.waitUntil(self.registration.showNotification('Echome', {
    body: typeof data.body === 'string' ? data.body : '小家有一条新消息。',
    icon:'/placeholder.svg', tag:typeof data.id === 'string' ? data.id : 'echome-new',
    data:{url:data.url}
  }));
});
self.addEventListener('notificationclick', event => {
  event.notification.close();
  const route = event.notification.data?.url;
  const safe = typeof route === 'string' && /^\/#(?:(?:notes|journal)\/[a-f0-9-]{36}|settings|chat)$/.test(route);
  event.waitUntil(self.clients.openWindow(safe ? route : '/#home'));
});
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(
    [...allowed].map(path => new Request(path,{credentials:'omit',cache:'reload'}))
  )));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith('echome-public-shell-') && key !== cacheName)
    .map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const {request} = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).catch(async () =>
      (await caches.open(cacheName)).match('/offline.html')));
  } else if (!url.search && allowed.has(url.pathname)) {
    event.respondWith(caches.open(cacheName).then(async cache =>
      (await cache.match(url.pathname)) || fetch(request)));
  }
});
