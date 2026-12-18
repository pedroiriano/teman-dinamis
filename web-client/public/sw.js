// Service Worker App-Shell Teman Dinamis (Strict Non-PDP).
// Aturan keamanan & UU PDP:
// 1. HANYA menyimpan aset statis build (/assets/*), aset merek (/brand/*, ikon, manifest),
//    dan shell /index.html untuk pemulihan navigasi offline pada rute responden publik (/f/{uuid}).
// 2. TIDAK PERNAH men-cache /api/*, /s/*, /result/*, /verify/*, permintaan non-GET,
//    atau respons yang membawa Set-Cookie / Cache-Control: no-store / private.

const CACHE_NAME = 'td-shell-v1';
const PRECACHE_URLS = [
  '/manifest.webmanifest',
  '/favicon.svg',
  '/brand/teman-dinamis-icon.svg',
  '/brand/teman-dinamis-navbar.svg',
];

const PUBLIC_FORM_PATH = /^\/f\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/?$/;

function isCacheableStaticPath(pathname) {
  return (
    pathname.startsWith('/assets/') ||
    pathname.startsWith('/brand/') ||
    pathname === '/favicon.svg' ||
    pathname === '/favicon.ico' ||
    pathname === '/apple-touch-icon.png' ||
    pathname === '/manifest.webmanifest'
  );
}

function isSafeToCacheResponse(response) {
  if (!response || !response.ok || response.type !== 'basic') return false;
  const cc = (response.headers.get('cache-control') || '').toLowerCase();
  if (cc.includes('no-store') || cc.includes('private')) return false;
  if (response.headers.has('set-cookie')) return false;
  return true;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_URLS).catch(() => {}))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Jangan pernah menyentuh jalur API, sesi, tautan singkat, hasil pribadi, atau verifikasi sertifikat.
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/s/') ||
    url.pathname.startsWith('/result/') ||
    url.pathname.startsWith('/verify/') ||
    url.pathname === '/sw.js'
  ) {
    return;
  }

  // 1. Aset statis content-hashed (/assets/*) & aset merek: cache-first aman.
  if (isCacheableStaticPath(url.pathname)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((network) => {
          if (isSafeToCacheResponse(network)) {
            const copy = network.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return network;
        });
      }),
    );
    return;
  }

  // 2. Navigasi formulir publik (/f/{uuid}): network-first; saat offline total, sajikan app shell
  //    agar RespondentPage tetap dapat memuat progres non-PDP lokal dan antrean sinkronisasi.
  if (request.mode === 'navigate' && PUBLIC_FORM_PATH.test(url.pathname)) {
    event.respondWith(
      fetch(request)
        .then((network) => {
          if (network.ok && network.type === 'basic' && !network.headers.has('set-cookie')) {
            // Simpan shell statis /index.html terpisah tanpa query/token/hash.
            const copy = network.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('/__td_offline_shell__', copy)).catch(() => {});
          }
          return network;
        })
        .catch(() => caches.match('/__td_offline_shell__').then((shell) => shell || Response.error())),
    );
  }
});
