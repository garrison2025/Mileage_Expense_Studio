const CACHE_NAME = 'mileage-expense-studio-v8';
const PRECACHE_URLS = [
  '/',
  '/irs-mileage-log-template/',
  '/mileage-reimbursement-form/',
  '/business-expense-tracker/',
  '/irs-mileage-rate/',
  '/petty-cash-log-template/',
  '/california-mileage-reimbursement/',
  '/bookkeeping-price-calculator/',
  '/manifest.webmanifest',
  '/assets/brand-mark.svg?v=2',
  '/fonts/fraunces-latin-var.woff2',
  '/fonts/plus-jakarta-sans-latin-var.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(PRECACHE_URLS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // Strictly never cache or intercept Private Mode (/private/) or live deployment provenance
  if (url.pathname.startsWith('/private') || url.pathname === '/build-info.json') return;

  if (url.pathname.startsWith('/assets/') || url.pathname.startsWith('/fonts/') || url.pathname.startsWith('/previews/') || url.pathname.startsWith('/_astro/')) {
    event.respondWith(
      caches.match(req).then((hit) =>
        hit ||
        fetch(req).then((res) => {
          if (res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        })
      )
    );
    return;
  }

  // Network-first with cache fallback for HTML pages so offline use works cleanly
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && req.headers.get('accept')?.includes('text/html')) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});
