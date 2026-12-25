'use strict';
const prefix = 'nitzanim-race-hub-shell-';
const cacheName = `${prefix}v21`;
const paths = ['./','./index.html','./prep.html','./certificate.html','./certificate.js','./hub.css','./hub-data.js','./hub.js','./nitzi.svg','./nitzanim-official.png','./assistant-hebrew.woff2','./assistant-latin.woff2','./secular-one-hebrew.woff2','./secular-one-latin.woff2'];
const scope = self.registration.scope;
const urls = new Set(paths.map(path => new URL(path, scope).href));
const navigationBudget = 3000;
const homeDocuments = new Set(paths.slice(0, 2).map(path => new URL(path, scope).href));
self.addEventListener('install', event => event.waitUntil((async() => {
  const cache = await caches.open(cacheName);
  // A new shell must include current documents, not fresh-by-age copies in the HTTP cache.
  await cache.addAll(paths.map(path => {
    const url = new URL(path, scope);
    return path === './' || url.pathname.endsWith('.html') ? new Request(url, {cache: 'reload'}) : url;
  }));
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
  if (event.request.mode === 'navigate' && homeDocuments.has(url.href)) {
    const opened = caches.open(cacheName);
    const refreshed = fetch(event.request).then(async response => {
      if (response.ok) {
        const copy = response.clone();
        await opened.then(cache => cache.put(url.href, copy)).catch(() => {});
      }
      return { response };
    }).catch(error => ({ error }));
    event.waitUntil(refreshed.then(() => {}));
    event.respondWith(opened.then(async cache => {
      const saved = await cache.match(url.href);
      if (!saved) {
        const result = await refreshed;
        if (result.response) return result.response;
        throw result.error;
      }
      let timer;
      const budget = new Promise(resolve => { timer = setTimeout(() => resolve(saved), navigationBudget); });
      return Promise.race([refreshed.then(result => result.response ?? saved), budget]).finally(() => clearTimeout(timer));
    }));
    return;
  }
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
