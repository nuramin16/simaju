/* Push notifikasi OneSignal — hanya dimuat bila worker didaftarkan oleh OneSignal (sw.js?appId=…, setelah warga menekan Aktifkan).
 * Pendaftaran biasa (tanpa appId) TIDAK memuat apa pun dari internet, sehingga worker langsung aktif dan aplikasi
 * bisa dipasang di HP lambat / jaringan lemah. Dibungkus try/catch agar cache offline tetap hidup bila CDN tidak terjangkau. */
if (/[?&]appId=/.test(self.location.search)) { try { importScripts('https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.sw.js'); } catch (e) { /* push belum tersedia; cache offline tetap jalan */ } }
/* SI-MAJU PRO — Service Worker
 * - Aset statis ber-versi (?v=...)  : cache-first  -> terbuka instan, juga saat offline
 * - index.html & js/config.js        : tampil dari cache SEGERA, lalu diperbarui di latar belakang (tanpa menunggu jaringan)
 * - Font/ikon CDN                    : stale-while-revalidate
 * - Permintaan ke Google (GAS)       : TIDAK PERNAH di-cache (data selalu dari server)
 * Naikkan VERSI saat Anda mengubah berkas statis agar cache lama dibuang. */
const VERSI = 'simaju-2.8.0';
const BADGE = 'simaju-badge';   // penghitung lencana ikon (dipertahankan antar versi)
const SHELL = ['./', './index.html', './css/style.css?v=2.8.0', './js/app.js?v=2.8.0', './js/config.js', './manifest.json', './assets/logo.png', './assets/icon-192.png', './assets/favicon-32.png'];

// CSS font/ikon dari CDN: diunduh di latar belakang (tidak menahan pemasangan worker)
const CDN_CSS = ['https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;600;700;800&display=swap', 'https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSI).then(c => {
    CDN_CSS.forEach(u => { fetch(u, { mode: 'no-cors' }).then(r => c.put(u, r)).catch(() => null); });
    return Promise.all(SHELL.map(u => fetch(new Request(u, { cache: 'reload' })).then(r => (r && r.ok ? c.put(u, r) : null)).catch(() => null)));
  }).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSI && k !== BADGE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

// Dokumen (index.html, config.js, manifest): jawab dari cache SEKETIKA; perbarui di latar belakang untuk pembukaan berikutnya.
function dokumen(req, nav) {
  const kunci = nav ? './index.html' : req;
  let selesai; const upd = new Promise(r => { selesai = r; });
  const res = caches.open(VERSI).then(c => c.match(kunci, { ignoreSearch: !!nav }).then(hit => {
    const net = fetch(nav ? new Request('./index.html', { cache: 'reload' }) : req).then(r => { if (r && r.ok) c.put(kunci, r.clone()); return r; }).catch(() => null);
    net.then(selesai, selesai);
    if (hit) return hit;
    return net.then(r => r || c.match('./index.html') || Response.error());
  }));
  return { res: res, upd: upd };
}
function cacheFirst(req) {
  return caches.match(req).then(r => r || fetch(req).then(res => { if (res && res.ok) { const cp = res.clone(); caches.open(VERSI).then(c => c.put(req, cp)); } return res; }));
}
function staleWhileRevalidate(req) {
  return caches.open(VERSI).then(c => c.match(req).then(hit => {
    const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res; }).catch(() => hit);
    return hit || net;
  }));
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (/(^|\.)google\.com$|googleusercontent\.com$/.test(u.hostname) && !/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname)) return;   // GAS: biarkan lewat
  if (u.origin === location.origin) {
    const nav = req.mode === 'navigate' || /\/(index\.html)?$/.test(u.pathname);
    if (nav || /\/js\/config\.js$/.test(u.pathname) || /\/manifest\.json$/.test(u.pathname)) {
      const d = dokumen(req, nav);
      e.respondWith(d.res);
      e.waitUntil(d.upd);   // pembaruan latar belakang tetap selesai walau halaman sudah tampil
      return;
    }
    e.respondWith(cacheFirst(req)); return;
  }
  if (/fonts\.(googleapis|gstatic)\.com$|cdn\.jsdelivr\.net$/.test(u.hostname)) e.respondWith(staleWhileRevalidate(req));
});

// ── Lencana ikon (App Badging API): hitung kabar yang masuk saat aplikasi tidak sedang dilihat ──
async function badgeGet() { try { const r = await (await caches.open(BADGE)).match('n'); return r ? (Number(await r.text()) || 0) : 0; } catch (e) { return 0; } }
async function badgeSet(n) {
  try { await (await caches.open(BADGE)).put('n', new Response(String(n))); } catch (e) { /* abaikan */ }
  try { if (self.navigator && 'setAppBadge' in self.navigator) { if (n > 0) await self.navigator.setAppBadge(n); else await self.navigator.clearAppBadge(); } } catch (e) { /* abaikan */ }
}
self.addEventListener('push', e => {
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(cs => {
    if (cs.some(c => c.visibilityState === 'visible')) return null;   // aplikasi sedang dilihat: tidak perlu lencana
    return badgeGet().then(n => badgeSet(n + 1));
  }).catch(() => null));
});
self.addEventListener('message', e => { if (e.data && e.data.t === 'badge-clear') e.waitUntil(badgeSet(0)); });
