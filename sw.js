/* 排班表 Service Worker
   策略：同源檔案一律「先連網、失敗才用快取」。
   這樣只要有網路就一定拿到最新版本，不會發生更新了卻還看到舊畫面的情況；
   沒網路時才從快取開啟，Firestore 自己的離線快取會接手顯示資料。
   v2（2026-12-12）：預先快取補上 maskable 與 apple-touch-icon（含網頁實際用的 ?v=2 網址）；
   離線時只有「打開頁面」才退回 index.html，圖示等其他檔案不再拿到 HTML；
   更新時只刪班表自己的舊快取（paiban-），同一個網站（markakann.github.io）其他 App 的快取不動。 */
const CACHE = 'paiban-v2';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png',
  './icon-192.png?v=2', './icon-512.png?v=2', './icon-maskable-512.png?v=2', './apple-touch-icon.png?v=2'
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE)
      .then(c => Promise.all(SHELL.map(u => c.add(u).catch(() => {}))))   // 某個檔案抓不到也不要讓安裝整個失敗
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(ks => Promise.all(ks.filter(k => k.startsWith('paiban-') && k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  // Firebase、行事曆、jsPDF 等外部請求完全不攔截，交給瀏覽器原本的流程
  if (url.origin !== self.location.origin) return;

  e.respondWith(
    fetch(req)
      .then(res => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then(c => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() =>
        caches.match(req).then(hit => {
          if (hit) return hit;
          if (req.mode === 'navigate') return caches.match('./index.html');   // 打開頁面（網址可能帶 ?c=…）：用快取的班表
          return caches.match(req, { ignoreSearch: true });                   // 其他檔案：同一個檔案的其他版本
        }).then(r => r || Response.error())
      )
  );
});
