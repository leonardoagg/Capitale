import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import vm from "node:vm";

test("la shell offline serve la demo e le risorse grafiche dal proprio sottopercorso", async () => {
  const script = await readFile(new URL("../sw.js", import.meta.url), "utf8");
  const handlers = new Map();
  const assets = new Set();
  let cacheName;
  const scope = "https://example.test/capitale/";
  const self = {
    registration: { scope }, location: new URL(scope),
    addEventListener: (name, fn) => handlers.set(name, fn), skipWaiting() {}
  };
  const cache = {
    async addAll(requests) {
      for (const request of requests) {
        assert.equal(request.cache, "reload");
        assert.ok(request.url.startsWith(scope));
        await access(new URL("../" + request.url.slice(scope.length), import.meta.url));
        assets.add(request.url);
      }
    },
    async match(request) {
      const url = new URL(request.url ?? request, scope).href;
      return assets.has(url) ? url : undefined;
    }
  };
  const caches = { open: async (name) => { cacheName = name; return cache; } };
  vm.runInNewContext(script, { self, URL, Request, caches, fetch: async () => { throw Error("offline"); } });
  let installation;
  handlers.get("install")({ waitUntil: (promise) => { installation = promise; } });
  await installation;
  function offline(url, mode = "navigate") {
    let response;
    handlers.get("fetch")({ request: { url, method: "GET", mode }, respondWith: (promise) => { response = promise; } });
    return response;
  }
  const revision = cacheName?.match(/^capitale-shell-v(\d+)$/)?.[1];
  assert.ok(revision);
  const entrypoint = `js/pwa-start.js?v=${revision}`;
  for (const path of ["index.html", "demo.html"]) {
    const html = await readFile(new URL(`../${path}`, import.meta.url), "utf8");
    assert.ok(html.includes(`src="./${entrypoint}"`), path);
  }
  const startup = await readFile(new URL("../js/pwa-start.js", import.meta.url), "utf8");
  assert.ok(startup.includes(`const version = "${cacheName}";`));

  for (const path of ["demo.html", "index.html", "css/dashboard.css", "css/sections.css", "assets/rosette.svg", "js/ui/graphics.js", "js/backup/webhook.js", "js/db/protected-data.js", "js/ui/webhook-panel.js", "js/app-version.js", entrypoint, "js/domain/monthly-consolidation.js"]) {
    assert.equal(await offline(scope + path), scope + path);
  }
  assert.equal(await offline(scope), scope + "index.html");
  assert.equal(offline("https://example.test/altro/"), undefined);
  assert.equal(offline("https://esterno.test/capitale/"), undefined);
});

test("il pacchetto Home Assistant include gli stessi filtri e la stessa shell offline", async () => {
  const bundle = new URL("../deploy/home-assistant/capitale/", import.meta.url);
  for (const path of ["demo.html", "index.html", "css/chart.css", "css/planned.css", "css/dashboard.css", "css/sections.css", "js/app-version.js", "js/domain/movements.js", "js/domain/wealth.js", "js/domain/monthly-consolidation.js", "js/pwa-start.js", "js/ui/shell.js", "sw.js"]) {
    const [source, deployed] = await Promise.all([
      readFile(new URL("../" + path, import.meta.url)),
      readFile(new URL(path, bundle))
    ]);
    assert.ok(source.equals(deployed), path);
  }
});

test("il service worker lascia passare le richieste POST del backup anche sulla propria origine", async () => {
  const script = await readFile(new URL("../sw.js", import.meta.url), "utf8");
  const handlers = new Map();
  const scope = "https://example.test/capitale/";
  const self = {
    registration: { scope }, location: new URL(scope),
    addEventListener: (name, fn) => handlers.set(name, fn)
  };
  vm.runInNewContext(script, { self, URL });
  for (const url of [scope + "backup", "https://destinazione.example.test/archivio"]) {
    handlers.get("fetch")({
      request: { url, method: "POST" },
      respondWith() { throw new Error("Il POST non deve passare per la cache."); }
    });
  }
});

test("il bundle statico include tutti i moduli usati dal backup automatico", async () => {
  const bundle = new URL("../deploy/home-assistant/capitale/", import.meta.url);
  for (const path of [
    "css/modal.css", "js/app.js", "js/backup/backup.js", "js/backup/crypto.js", "js/backup/webhook.js",
    "js/db/database.js", "js/db/protected-data.js", "js/db/schema.js", "js/ui/webhook-panel.js"
  ]) {
    const [source, deployed] = await Promise.all([
      readFile(new URL("../" + path, import.meta.url)),
      readFile(new URL(path, bundle))
    ]);
    assert.ok(source.equals(deployed), path);
  }
});

test("i moduli dell’assistente sono tutti inclusi nella cache offline e nel bundle Home Assistant", async () => {
  const worker = await readFile(new URL("../sw.js", import.meta.url), "utf8");
  for (const path of [
    "js/domain/account-movement-assistant.js", "js/ui/account-movement-assistant.js",
    "js/ui/components.js", "js/domain/money.js", "css/modal.css"
  ]) {
    assert.ok(worker.includes(`"./${path}"`), path);
    const [source, deployed] = await Promise.all([
      readFile(new URL("../" + path, import.meta.url)),
      readFile(new URL("../deploy/home-assistant/capitale/" + path, import.meta.url))
    ]);
    assert.ok(source.equals(deployed), path);
  }
});
