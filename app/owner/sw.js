/*
 * The worker of the owner's money app (v1.109): the app itself kept on the phone (it opens at once, without the internet too), and the
 * notifications. Its version, its files and its name are written in by scripts/site.cjs. Only /owner/ is its own.
 */
const VER = '__VER__';
const FILES = __FILES__;
/** What an invoice's PDF is drawn with: kept once it was needed; the same file of the next version is not brought again. */
const LATER = __LATER__;
const APP = 'mg-owner-app-';
const MORE = 'mg-owner-more';

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(APP + VER)
      .then(async (c) => {
        await c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })));
        // Just published, the site may still give the page of before, with files that are gone: not kept — asked again at the next opening.
        const page = await (await c.match('./')).text();
        if ((page.match(/assets\/[\w.-]+/g) || []).every((a) => FILES.some((f) => f.endsWith(a)))) return;
        await caches.delete(APP + VER);
        throw new Error('the page of another version');
      })
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith(APP) && k !== APP + VER).map((k) => caches.delete(k))))
      .then(async () => {
        const c = await caches.open(MORE);
        for (const r of await c.keys()) if (!LATER.some((f) => r.url.endsWith(f))) await c.delete(r);
      })
      .then(() => self.clients.claim()),
  );
});
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || !r.url.startsWith(self.registration.scope)) return;
  if (LATER.some((f) => r.url.endsWith(f))) {
    e.respondWith(
      caches.open(MORE).then(async (c) => {
        const hit = await c.match(r.url);
        if (hit) return hit;
        const got = await fetch(r);
        if (got.ok) e.waitUntil(c.put(r.url, got.clone()));
        return got;
      }),
    );
    return;
  }
  // The page is one, whatever is after its address (`?open=…`).
  const page = r.mode === 'navigate';
  e.respondWith(caches.open(APP + VER).then((c) => c.match(page ? './' : r, { ignoreSearch: true }).then((hit) => hit || fetch(r))));
});

/*
 * The message is what an iPhone shows by itself (Declarative Web Push: { web_push: 8030, notification: { title, body, navigate, … } }) — an
 * older iPhone, Android and the browsers of a computer give it here. One is always shown, whatever came: three pushes that show nothing,
 * and an iPhone takes the notifications away.
 */
self.addEventListener('push', (e) => {
  let d = {};
  try {
    d = e.data ? e.data.json() : {};
  } catch {
    d = {};
  }
  const n = d.notification || {};
  e.waitUntil(
    (async () => {
      await self.registration.showNotification(n.title || '%OWNER_NAME%', {
        body: n.body || '',
        lang: n.lang || 'en',
        icon: 'icon-192.png',
        badge: 'badge.png',
        ...(n.tag ? { tag: n.tag, renotify: true } : {}),
        data: { url: n.navigate || '' },
      });
      try {
        if (d.app_badge > 0 && self.navigator.setAppBadge) await self.navigator.setAppBadge(Number(d.app_badge));
      } catch {
        // no badge on this system
      }
    })(),
  );
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = String((e.notification.data && e.notification.data.url) || '');
  // Only this app's own places.
  const to = url.startsWith(self.registration.scope) ? url : self.registration.scope;
  e.waitUntil(
    (async () => {
      for (const c of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) {
        if (!c.url.startsWith(self.registration.scope)) continue;
        try {
          await c.focus();
          c.postMessage({ open: new URL(to).searchParams.get('open') || '' });
          return;
        } catch {
          // opened anew
        }
      }
      await self.clients.openWindow(to);
    })(),
  );
});
