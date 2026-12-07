const CACHE_NAME = "capitale-shell-v67";
const APP_SHELL = [
  "./index.html",
  "./demo.html",
  "./manifest.webmanifest",
  "./css/app.css",
  "./css/dashboard.css",
  "./css/sections.css",
  "./assets/rosette.svg",
  "./js/ui/graphics.js",
  "./css/forms.css",
  "./css/controls.css",
  "./css/editing.css",
  "./css/month.css",
  "./css/planned.css",
  "./css/modal.css",
  "./css/chart.css",
  "./css/storage.css",
  "./js/app.js",
  "./js/app-version.js",
  "./js/pwa-start.js?v=67",
  "./js/demo-app.js",
  "./js/demo/fixture.js",
  "./js/db/database.js",
  "./js/db/protected-data.js",
  "./js/db/schema.js",
  "./js/domain/money.js",
  "./js/domain/date.js",
  "./js/domain/validation.js",
  "./js/domain/movements.js",
  "./js/domain/monthly-consolidation.js",
  "./js/domain/wealth.js",
  "./js/domain/account-movement-assistant.js",
  "./js/backup/backup.js",
  "./js/backup/crypto.js",
  "./js/backup/webhook.js",
  "./js/ui/webhook-panel.js",
  "./js/backup/csv.js",
  "./js/security/pin.js",
  "./js/storage/persistence.js",
  "./js/ui/shell.js",
  "./js/ui/components.js",
  "./js/ui/account-movement-assistant.js",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const requests = APP_SHELL.map((path) => new Request(new URL(path, self.registration.scope), { cache: "reload" }));
    await cache.addAll(requests);
  })());
});

self.addEventListener("message", (event) => {
  if (event.data === "shell-version") event.ports[0]?.postMessage(CACHE_NAME);
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter((key) => key.startsWith("capitale-") && key !== CACHE_NAME)
      .map((key) => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin || !url.href.startsWith(self.registration.scope)) return;

  event.respondWith((async () => {
    const cache = await caches.open(CACHE_NAME);
    const isStartUrl = event.request.mode === "navigate" && url.pathname === new URL(self.registration.scope).pathname;
    const cached = await cache.match(isStartUrl ? "./index.html" : event.request);
    if (cached) return cached;
    return fetch(event.request);
  })());
});
