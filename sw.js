/* 排班表 Service Worker
   策略：同源檔案一律「先連網、失敗才用快取」。
   這樣只要有網路就一定拿到最新版本，不會發生更新了卻還看到舊畫面的情況；
   沒網路時才從快取開啟，Firestore 自己的離線快取會接手顯示資料。
   v2（2026-12-12）：預先快取補上 maskable 與 apple-touch-icon（含網頁實際用的 ?v=2 網址）；
   離線時只有「打開頁面」才退回 index.html，圖示等其他檔案不再拿到 HTML；
   更新時只刪班表自己的舊快取（paiban-），同一個網站（markakann.github.io）其他 App 的快取不動。
   v3（2026-12-17）：接收推播通知（伺服器送 FCM 資料訊息，這裡顯示）；點通知打開或切回班表，
   並帶 go（班表／換班／劃假…）與 ym（月份）讓 App 直接打開對應的畫面。
   v4（2026-12-17）：通知的小圖示改用 badge-96.png（白色「班」字＋透明底）。Android 通知列的小圖示只看透明度，
   原本用彩色、不透明的 icon-192 會變成一個方塊。同一則（同 tag）再來時也會響（renotify）。 */
const CACHE = 'paiban-v4';
const SHELL = [
  './', './index.html', './manifest.webmanifest',
  './icon-192.png', './icon-512.png', './icon-maskable-512.png', './apple-touch-icon.png', './badge-96.png',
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

// ── 推播通知：伺服器送來 {data:{title, body, type, tag, go, ym}}，一律馬上顯示（iPhone 規定收到就要顯示）──
self.addEventListener('push', e => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (err) { try { p = { data: { body: e.data.text() } }; } catch (x) { p = {}; } }
  const d = (p && (p.data || p.notification)) || p || {};
  const title = d.title || '我的班表';
  e.waitUntil(self.registration.showNotification(title, {
    body: d.body || '',
    icon: './icon-192.png?v=2',
    badge: './badge-96.png',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    data: { type: d.type || '', go: d.go || 'sheet', ym: d.ym || '' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const d = e.notification.data || {}, scope = self.registration.scope;
  const q = '?go=' + encodeURIComponent(d.go || 'sheet') + (d.ym ? '&ym=' + encodeURIComponent(d.ym) : '');
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
      for (const c of cs) {
        if (c.url.startsWith(scope) && 'focus' in c) {   // App 開著：叫它切過去，再切到前面
          c.postMessage({ paibanGo: d.go || 'sheet', ym: d.ym || '' });
          return c.focus();
        }
      }
      return self.clients.openWindow ? self.clients.openWindow(scope + q) : null;
    })
  );
});
