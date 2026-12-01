/* Generated at build time. Intentionally no skipWaiting or clients.claim:
   new versions wait until existing app windows close, never reload a workout. */
const VERSION = __VERSION__;
const FILES = __FILES__;
const BASE = new URL('./', self.location.href);
const PREFIX = `kickr-shell-${BASE.pathname}-`;
const CACHE = PREFIX + VERSION;
const urls = FILES.map(file => new URL(file, BASE).href);
self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(urls)));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)))));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== BASE.origin || url.search) return;
  // Only the app entry point and explicit build assets. Other requests use network.
  const navigation = request.mode === 'navigate' && (url.href === BASE.href || url.href === new URL('index.html', BASE).href);
  const key = navigation ? new URL('index.html', BASE).href : url.href;
  if (!urls.includes(key)) return;
  event.respondWith(caches.open(CACHE).then(async cache => (await cache.match(key)) || fetch(request)));
});
