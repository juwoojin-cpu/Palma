/* 팔마 PALMA — 오프라인 캐시 (PWA)
   HTTPS 또는 localhost 에서만 동작합니다. file:// 로 열면 등록되지 않지만 앱은 정상 작동합니다. */
const CACHE = 'palma-v8';
/* index.html 의 ?v=8 과 반드시 같은 버전을 써야 캐시가 갱신됩니다. */
const V = '8';
const ASSETS = [
  './',
  './index.html',
  `./styles.css?v=${V}`,
  `./app.js?v=${V}`,
  `./analysis.js?v=${V}`,
  `./adAdapter.js?v=${V}`,
  `./palma-vision.js?v=${V}`,
  './manifest.json',
  './assets/sample-palm.jpg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // stale-while-revalidate 로 받아 GitHub Pages 의 HTTP 캐시에 걸린 옛 파일이 굳지 않게 함
      .then((cache) => Promise.all(ASSETS.map((url) =>
        cache.add(new Request(url, { cache: 'reload' })).catch(() => null))))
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
  if (url.origin !== self.location.origin) return;

  // AI API 호출 등 외부 도메인은 캐시하지 않음
  if (url.hostname.includes('googleapis.com') || url.hostname.includes('openai.com') || url.hostname.includes('coupang.com')) return;

  // 화면(HTML) 은 네트워크 우선(HTTP 캐시도 건너뜀) → 새 배포가 곧바로 반영되고, 오프라인일 때만 캐시 사용
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(new Request(req.url, { cache: 'no-store', credentials: 'same-origin' })).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => caches.match(req).then((hit) => hit || caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((cached) => {
      if (cached) return cached;
      return fetch(req).then((res) => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      }).catch(() => caches.match('./index.html'));
    })
  );
});
