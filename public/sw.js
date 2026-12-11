// Service worker for the home-screen app.
// - Pages: network first, falling back to the last copy so the app still opens without signal.
// - Built files (/assets/*, hashed): cached forever once fetched.
// - The few read-only API calls the dashboard opens with: network first, with the last good answer kept as an
//   offline copy (marked with an x-offline-copy header so the app can say it's showing saved data).
// - Everything else (writes, other API calls): straight to the network, never cached.
const SHELL = 'shell-v8'; // v8: /api/profile kept offline too
const DATA = 'data-v1';
const OFFLINE_API = ['/api/profile', '/api/status', '/api/athlete', '/api/dashboard', '/api/sync/status'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL).then((c) => c.addAll(['/', '/icon.svg', '/manifest.webmanifest'])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== SHELL && k !== DATA).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname === '/' && url.search === '?latest') return; // the app asking whether a new version is live

  if (url.pathname.startsWith('/api/')) {
    if (OFFLINE_API.includes(url.pathname)) event.respondWith(apiWithOfflineCopy(req));
    return;
  }
  if (req.mode === 'navigate') {
    event.respondWith(fetch(req).then((res) => {
      if (res.ok) caches.open(SHELL).then((c) => c.put('/', res.clone()));
      return res;
    }).catch(() => caches.match('/')));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
      return res;
    })));
    return;
  }
  // Icons, manifest: whatever's cached now, refreshed in the background.
  event.respondWith(caches.match(req).then((hit) => {
    const fresh = fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(SHELL).then((c) => c.put(req, copy)); }
      return res;
    }).catch(() => hit);
    return hit || fresh;
  }));
});

async function apiWithOfflineCopy(req) {
  try {
    const res = await fetch(req);
    if (res.ok) {
      const headers = new Headers(res.headers);
      headers.set('x-saved-at', new Date().toISOString());
      const body = await res.clone().blob();
      await (await caches.open(DATA)).put(req, new Response(body, { status: 200, headers }));
    }
    return res;
  } catch (err) {
    const hit = await (await caches.open(DATA)).match(req);
    if (!hit) throw err;
    const headers = new Headers(hit.headers);
    headers.set('x-offline-copy', hit.headers.get('x-saved-at') || '');
    return new Response(await hit.blob(), { status: 200, headers });
  }
}

// Signing out clears the saved copies.
self.addEventListener('message', (event) => {
  if (event.data === 'clear-data') event.waitUntil(caches.delete(DATA));
});
