import {branding} from './bank.mjs';
const cacheName = 'extempore-v1-' + self.registration.scope;
const files = ['./', './index.html', './style.css?layout=projector', './app.mjs', './engine.mjs', './bank.mjs'];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(cacheName);
    await cache.addAll([...files, branding.poster, branding.qr].filter(Boolean));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', event => {
  const {request} = event;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(request);
      if (response.ok) await cache.put(request, response.clone());
      return response;
    } catch {
      return await cache.match(request) ??
        (request.mode === 'navigate' ? await cache.match('./index.html') : undefined) ??
        Response.error();
    }
  })());
});
