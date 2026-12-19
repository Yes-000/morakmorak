// UnM 서비스워커. 오프라인 셸만 캐시한다.
// - 같은 출처 GET만 다룬다. API(workers.dev) 응답은 인증 정보가 담길 수
//   있어 절대 캐시하지 않는다(이전 버전은 모든 GET을 캐시했다).
// - version.json/APK/다운로드 파일은 항상 네트워크에서 받는다(업데이트
//   확인이 낡은 캐시를 보면 안 된다).
// - 성공(200) 응답만 캐시하고, 활성화 때 옛 캐시를 지운다.
const CACHE = 'unm-v4';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/icon-512.png'];
const NEVER_CACHE = ['/version.json', '/morakmorak.apk', '/morakmorak-windows.zip', '/sw.js'];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return; // API 등 외부 출처는 캐시 금지
  if (NEVER_CACHE.includes(url.pathname) || url.pathname.startsWith('/win/')) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('/index.html'))),
  );
});
