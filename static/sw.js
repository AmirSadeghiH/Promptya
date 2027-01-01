/* Promptya service worker — offline shell + smart caching */
const VERSION = "promptya-v11-console";
const STATIC_CACHE = `${VERSION}-static`;
const PAGE_CACHE = `${VERSION}-pages`;
const IMAGE_CACHE = `${VERSION}-images`;

/* Page routes are served at /en/… and /fa/…, and the unprefixed aliases still
   resolve, so this stays on "/" deliberately: the installed app should open the
   reader's own language without a redirect, and every link inside it is built
   from the active language prefix. */
const PRECACHE_URLS = [
  "/static/css/app.css",
  "/static/css/premium.css",
  "/static/css/redesign.css",
  "/static/js/app.js",
  "/static/js/vendor/gsap.min.js",
  "/static/js/vendor/ScrollTrigger.min.js",
  "/static/js/motion.js",
  "/static/js/i18n.js",
  "/static/js/theme.js",
  "/static/js/nav.js",
  "/static/js/player.js",
  "/static/icons/icon-192.png",
  "/static/icons/icon-512.png",
  "/static/icons/apple-touch-icon.png",
  "/static/manifest.webmanifest",
  "/offline/",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !key.startsWith(VERSION))
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  /* Never cache admin or API traffic. */
  if (url.pathname.startsWith("/admin/") || url.pathname.startsWith("/api/")) return;
  /* …and never the crawler documents. robots.txt is an instruction, not a page:
     serving a stale copy means a policy change does not reach the crawlers it was
     made for. The sitemap is the same argument, and both are tiny. */
  if (url.pathname === "/robots.txt" || url.pathname.endsWith("/sitemap.xml")) return;
  /* The worker script itself is never cached — a stale copy would keep an old
     worker alive forever. */
  if (url.pathname === "/sw.js") return;

  // Static assets & media: cache-first (stale-while-revalidate)
  if (
    url.pathname.startsWith("/static/") ||
    url.pathname.startsWith("/media/")
  ) {
    const cacheName = url.pathname.startsWith("/media/") ? IMAGE_CACHE : STATIC_CACHE;
    event.respondWith(
      caches.open(cacheName).then(async (cache) => {
        const cached = await cache.match(request);
        const fetchPromise = fetch(request)
          .then((response) => {
            if (response.ok) cache.put(request, response.clone());
            return response;
          })
          .catch(() => cached);
        return cached || fetchPromise;
      })
    );
    return;
  }

  // Pages: network-first, then store what the network hands back, then fall back
  // to cache and the offline page. The request URL is used directly as the cache
  // key so /en/feed/latest/ and /fa/feed/latest/ stay separate entries — a reader
  // in one language never grays out the other language's feed.
  event.respondWith(
    fetch(request)
      .then((response) => {
        if (!response.ok) {
          // A non-2xx network response is still the freshest copy for this request.
          // Hand it back so the reader sees the real server state (login redirect,
          // 404, rate-limit page) rather than a stale 200 from another language.
          return response;
        }
        const copy = response.clone();
        caches.open(PAGE_CACHE).then((cache) => cache.put(request, copy));
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        const offline = await caches.match("/offline/");
        if (offline) return offline;
        return new Response("You are offline.", {
          status: 503,
          headers: { "Content-Type": "text/plain" },
        });
      })
  );
});
