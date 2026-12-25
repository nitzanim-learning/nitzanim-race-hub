'use strict';
const prefix = 'nitzanim-race-hub-shell-';
const cacheName = `${prefix}v16`;
const paths = ['./','./index.html','./prep.html','./certificate.html','./certificate.js','./hub.css','./hub-data.js','./hub.js','./nitzi.svg','./nitzanim-official.png','./assistant-hebrew.woff2','./assistant-latin.woff2','./secular-one-hebrew.woff2','./secular-one-latin.woff2'];
const scope = self.registration.scope;
const urls = new Set(paths.map(path => new URL(path, scope).href));
self.addEventListener('install', event => event.waitUntil((async() => {
  const cache = await caches.open(cacheName);
  await cache.addAll(paths);
  await self.skipWaiting();
})()));
self.addEventListener('activate', event => event.waitUntil((async() => {
  for (const key of await caches.keys()) if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  url.search = '';
  // An anchor selects a place on the same cached page, not a different document.
  url.hash = '';
  if (event.request.method !== 'GET' || !urls.has(url.href)) return;
  event.respondWith((async() => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(event.request);
      if (response.ok) await cache.put(url.href, response.clone());
      return response;
    } catch (error) {
      const saved = await cache.match(url.href);
      if (saved) return saved;
      throw error;
    }
  })());
});
