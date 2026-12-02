import test from "node:test";
import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import vm from "node:vm";

test("la shell offline serve la demo e le risorse grafiche dal proprio sottopercorso", async () => {
  const script = await readFile(new URL("../sw.js", import.meta.url), "utf8");
  const handlers = new Map();
  const assets = new Set();
  const scope = "https://example.test/capitale/";
  const self = {
    registration: { scope }, location: new URL(scope),
    addEventListener: (name, fn) => handlers.set(name, fn), skipWaiting() {}
  };
  const cache = {
    async addAll(paths) {
      for (const path of paths) {
        await access(new URL("../" + path, import.meta.url));
        assets.add(new URL(path, scope).href);
      }
    },
    async match(request) {
      const url = new URL(request.url ?? request, scope).href;
      return assets.has(url) ? url : undefined;
    }
  };
  vm.runInNewContext(script, { self, URL, caches: { open: async () => cache }, fetch: async () => { throw Error("offline"); } });
  let installation;
  handlers.get("install")({ waitUntil: (promise) => { installation = promise; } });
  await installation;
  function offline(url, mode = "navigate") {
    let response;
    handlers.get("fetch")({ request: { url, method: "GET", mode }, respondWith: (promise) => { response = promise; } });
    return response;
  }
  for (const path of ["demo.html", "index.html", "css/dashboard.css", "css/sections.css", "assets/rosette.svg", "js/ui/graphics.js"]) {
    assert.equal(await offline(scope + path), scope + path);
  }
  assert.equal(await offline(scope), scope + "index.html");
  assert.equal(offline("https://example.test/altro/"), undefined);
  assert.equal(offline("https://esterno.test/capitale/"), undefined);
});
