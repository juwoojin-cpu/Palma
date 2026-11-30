/* 팔마 PALMA — 오프라인 캐시 (PWA)
   HTTPS 또는 localhost 에서만 동작합니다. file:// 로 열면 등록되지 않지만 앱은 정상 작동합니다. */
const CACHE = 'palma-v1';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './analysis.js',
  './adAdapter.js',
  './manifest.json',
  './assets/sample-palm.jpg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => Promise.all(ASSETS.map((url) => cache.add(url).catch(() => null))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // AI API 호출은 절대 캐시하지 않음
  if (url.hostname.includes('googleapis.com') || url.hostname.includes('openai.com') || url.hostname.includes('coupang.com')) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200 && url.origin === self.location.origin) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
