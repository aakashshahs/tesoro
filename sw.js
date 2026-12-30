// Offline shell: app files are cached; data always comes from the network (Supabase).
const CACHE = 'tesoro-v2.2.1';
const SHELL = ['./', 'index.html', 'css/app.css', 'js/app.js', 'js/backend.js', 'js/config.js', 'js/import.js', 'js/categorize.js', 'js/icons.js', 'js/voice.js', 'js/folder.js', 'js/reconcile.js', 'js/identify.js', 'js/readers.js', 'js/agents.js', 'js/ssy.js', 'js/periods.js', 'js/metrics.js', 'js/ui.js', 'js/members.js', 'js/onboarding.js', 'js/notes.js', 'js/pdftext.js', 'js/investreaders.js', 'vendor/pdf.min.mjs', 'vendor/pdf.worker.min.mjs', 'fonts/jakarta.woff2',
  'vendor/supabase.js', 'vendor/chart.umd.min.js', 'vendor/xlsx.full.min.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon.svg'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Supabase & other APIs: straight to network
  // network-first so updates show up immediately; cache is the offline fallback
  // 'no-cache' asks GitHub every time whether the file changed, so a new version shows on the next open.
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }   // never replace a good copy with an error page
    return res;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('index.html'))));
});
