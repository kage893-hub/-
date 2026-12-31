/* オフラインでも遊べるように、アプリ本体をキャッシュする。
 * ファイルを変えたら VERSION を上げること。 */
const VERSION = 'leopa-v163';
const FILES = [
  'js/pair-search.js',
  'js/new-year.js', 'assets/img/cage-newyear-back.webp', 'assets/img/kadomatsu.webp', 'assets/img/kagamiMochi.webp',
  'assets/img/cage-dohyo-back.webp', 'assets/img/cage-dohyo-floor.webp',
  'assets/img/cage-zen-back.webp', 'assets/img/cage-zen-floor.webp', 'assets/img/cage-zen-frame.webp', 'assets/img/cage-greenhouse-back.webp', 'assets/img/cage-greenhouse-floor.webp', 'assets/img/cage-greenhouse-frame.webp', 'assets/img/cage-coast-back.webp', 'assets/img/cage-coast-floor.webp', 'assets/img/cage-coast-frame.webp', 'assets/img/cage-loft-back.webp', 'assets/img/cage-loft-floor.webp', 'assets/img/cage-loft-frame.webp', 'assets/img/cage-birch-back.webp', 'assets/img/cage-birch-floor.webp', 'assets/img/cage-birch-frame.webp',
  'assets/licenses/generated-cages.json',
  'assets/licenses/themed-furniture.json',
  './', 'index.html', 'style.css', 'manifest.webmanifest',
  'js/vendor/three.min.js', 'js/vendor/fflate.min.js', 'js/vendor/fflate.LICENSE', 'js/genetics.js', 'js/secret-art.js', 'js/art.js', 'js/phoenix-fx.js', 'js/scene3d.js', 'js/music.js', 'js/kids.js', 'js/photo-save.js', 'js/study.js', 'js/family.js', 'js/compare.js', 'js/save-storage.js', 'js/activities.js', 'js/names.js', 'js/gallery.js', 'js/app.js',
  'assets/licenses/kenney-nature.txt', 'assets/licenses/kenney-nature-models.json',
  'assets/gecko.glb', 'assets/decor-kit.bin', 'assets/logo.webp',
  'assets/expo/achievement-dex.webp', 'assets/expo/achievement-generation.webp', 'assets/expo/achievement-care.webp', 'assets/expo/show-local.webp', 'assets/expo/show-region.webp', 'assets/expo/show-nation.webp', 'assets/expo/hero.webp', 'assets/expo/banner.webp', 'assets/expo/booth.webp', 'assets/expo/ticket.webp', 'assets/expo/trophy1.webp', 'assets/expo/trophy2.webp', 'assets/expo/trophy3.webp', 'assets/img/room-day.webp', 'assets/img/room-night.webp', 'assets/img/cage-gold-back.webp', 'assets/img/cage-gold-floor.webp', 'assets/img/cage-night-back.webp', 'assets/img/cage-night-floor.webp', 'assets/img/cage-gold-trim.webp', 'assets/img/moon.webp', 'assets/img/cage-night-trim.webp', 'assets/img/cage-wood-back.webp', 'assets/img/cage-wood-floor.webp', 'assets/img/cage-desert-back.webp', 'assets/img/cage-desert-floor.webp', 'assets/img/cage-glass-floor.webp', 'assets/img/cage-white-floor.webp', 'assets/img/cage-dino-back.webp', 'assets/img/cage-dino-floor.webp', 'assets/img/cage-candy-back.webp', 'assets/img/cage-candy-floor.webp', 'assets/img/license.webp', 'assets/logo.png', 'icons/favicon-64.png', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-192.png', 'icons/icon-maskable-512.png',
];

// 変更のない大きなファイルはHTTPキャッシュを再検証する。全件そろってから切り替える。
self.addEventListener('install', e => {
  const requests = FILES.map(url => new Request(url, { cache: 'no-cache' }));
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(requests)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => /^leopa-v\d+$/.test(k) && k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // 更新中も有効な版だけを読む。ホーム画面からパラメータ付きで開いた場合もオフライン対応。
  e.respondWith(caches.open(VERSION)
    .then(c => c.match(e.request, { ignoreSearch: e.request.mode === 'navigate' }))
    .then(hit => hit || fetch(e.request)));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    for (const c of list) if ('focus' in c) return c.focus();
    return self.clients.openWindow('./');
  }));
});
