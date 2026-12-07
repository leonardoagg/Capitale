import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { APP_VERSION } from "../js/app-version.js";

const root = new URL("../", import.meta.url);
const version = JSON.parse(readFileSync(new URL("package.json", root), "utf8")).version;
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

test("versione visibile, metadati npm e ultima voce del changelog coincidono", () => {
  assert.match(version, versionPattern);
  assert.equal(APP_VERSION, version, "Aggiornare la versione mostrata nelle Impostazioni.");

  const lock = JSON.parse(readFileSync(new URL("package-lock.json", root), "utf8"));
  assert.equal(lock.version, version, "Aggiornare la versione in package-lock.json.");
  assert.equal(lock.packages[""].version, version, "Aggiornare la versione del pacchetto in package-lock.json.");

  const changelog = readFileSync(new URL("CHANGELOG.md", root), "utf8");
  const heading = changelog.match(/^## .+$/m)?.[0] ?? "";
  const entry = heading.match(/^## \[([^\]]+)\] - \d{4}-\d{2}-\d{2}$/);
  assert.equal(entry?.[1], version, "Aggiungere in testa al changelog la versione corrente e la data.");
  const body = changelog.slice(changelog.indexOf(heading) + heading.length).split(/^## /m)[0];
  assert.ok(body.trim(), "Descrivere le modifiche nella voce della versione corrente.");
});

const base = process.env.CAPITALE_VERSION_BASE;
if (base) {
  test("la versione della pull request incrementa la patch o la minor di main", () => {
    const basePackage = execFileSync("git", ["show", `${base}:package.json`], { cwd: root, encoding: "utf8" });
    const previous = JSON.parse(basePackage).version;
    assert.match(previous, versionPattern);
    const [major, minor, patch] = previous.split(".").map(Number);
    const nextVersions = [`${major}.${minor}.${patch + 1}`, `${major}.${minor + 1}.0`];
    assert.ok(nextVersions.includes(version), `Versione ${version}, attesa ${nextVersions.join(" oppure ")}.`);
  });

  test("la nuova versione incrementa la revisione della cache offline", () => {
    const revision = (source) => Number(source.match(/^const CACHE_NAME = "capitale-shell-v(\d+)";$/m)?.[1]);
    const previousWorker = execFileSync("git", ["show", `${base}:sw.js`], { cwd: root, encoding: "utf8" });
    const currentWorker = readFileSync(new URL("sw.js", root), "utf8");
    assert.ok(revision(currentWorker) > revision(previousWorker), "Incrementare la revisione della cache in sw.js.");
  });
}
