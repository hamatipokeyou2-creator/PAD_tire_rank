'use strict';

const cacheName = 'pad-tier-images:' + new URL(self.registration.scope).pathname;
const assets = new URL('assets/', self.registration.scope).pathname;

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || !url.searchParams.has('v')) return;
  if (!url.pathname.startsWith(assets + 'icons/') && url.pathname !== assets + 'attribute-frames.png') return;
  event.respondWith(savedImage(request, url));
});

async function savedImage(request, url) {
  let cache;
  try {
    cache = await caches.open(cacheName);
    const saved = await cache.match(request);
    if (saved) return saved;
  } catch {
    return fetch(request);
  }
  const response = await fetch(request);
  if (response.ok) {
    try {
      await cache.put(request, response.clone());
      const old = (await cache.keys()).filter(key => key.url !== request.url && new URL(key.url).pathname === url.pathname);
      await Promise.all(old.map(key => cache.delete(key)));
    } catch {
      // Continue rendering when the browser cannot keep a copy.
    }
  }
  return response;
}
