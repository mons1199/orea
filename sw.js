// 홈 화면 설치용 최소 서비스 워커: 오프라인 캐시는 하지 않고 네트워크를 그대로 쓴다
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
