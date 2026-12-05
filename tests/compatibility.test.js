import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import "fake-indexeddb/auto";
import { restoreBackup, validateBackup } from "../js/backup/backup.js";
import { decryptBackup } from "../js/backup/crypto.js";
import { CapitaleDatabase } from "../js/db/database.js";
import { DB_SCHEMA_VERSION, STORE } from "../js/db/schema.js";
import { assistantEnabled } from "../js/domain/account-movement-assistant.js";
import { calculateMonthlySummary } from "../js/domain/movements.js";
import { calculateWealthHistory, calculateWealthSummary, calculateWealthVariation } from "../js/domain/wealth.js";

const fixtureUrl = (name) => new URL(`./fixtures/backups/${name}`, import.meta.url);
const stores = [STORE.positions, STORE.snapshots, STORE.snapshotItems, STORE.movements, STORE.plannedMovements, STORE.recurringPlannedMovements, STORE.categories, STORE.settings];
let databaseSequence = 0;

async function fixture(name) { return JSON.parse(await readFile(fixtureUrl(name), "utf8")); }
function nextDatabaseName(prefix) { databaseSequence += 1; return `${prefix}-${databaseSequence}`; }
function normalized(records) { return [...records].sort((left, right) => String(left.id ?? left.key).localeCompare(String(right.id ?? right.key))); }
async function exported(database) { return Object.fromEntries(await Promise.all(stores.map(async (store) => [store, normalized(await database.getAll(store))]))); }
function currentData(backup) { return Object.fromEntries(stores.map((store) => [store, normalized(backup.data[store] ?? [])])); }
function calculated(data) {
  const history = calculateWealthHistory(data.snapshots, data.snapshotItems);
  const movementSummary = calculateMonthlySummary(data.movements, "2026-11");
  return {
    wealth: calculateWealthSummary(data.positions),
    history,
    variation: calculateWealthVariation(history),
    movements: { ...movementSummary, movements: normalized(movementSummary.movements) }
  };
}

for (const version of [1, 2]) {
  test(`ripristina integralmente la fixture JSON storica v${version} nella versione corrente`, async () => {
    const backup = await fixture(`v${version}.json`);
    const database = await CapitaleDatabase.open({ databaseName: nextDatabaseName(`compat-json-v${version}`) });
    await database.put(STORE.security, { key: "pin", verifier: "resta-locale" });
    const before = calculated({ ...backup.data, plannedMovements: [], recurringPlannedMovements: [] });
    await restoreBackup(database, backup);
    assert.deepEqual(await exported(database), currentData(backup));
    assert.equal(assistantEnabled(await database.getAll(STORE.settings)), true);
    assert.deepEqual(calculated(await exported(database)), before);
    assert.deepEqual(await database.get(STORE.security, "pin"), { key: "pin", verifier: "resta-locale" });
    database.close();
  });

  test(`decifra e ripristina la fixture cifrata storica con payload v${version}`, async () => {
    const encrypted = await fixture(`encrypted-v${version}.json`);
    const backup = await decryptBackup(encrypted, `fixture-v${version}-password`);
    assert.equal(backup.formatVersion, version);
    const database = await CapitaleDatabase.open({ databaseName: nextDatabaseName(`compat-encrypted-v${version}`) });
    await restoreBackup(database, backup);
    assert.deepEqual(await exported(database), currentData(backup));
    assert.equal(assistantEnabled(await database.getAll(STORE.settings)), true);
    database.close();
  });
}

test("migra direttamente un database IndexedDB v1 completo senza alterare dati e inizializza i nuovi archivi", async () => {
  assert.equal(DB_SCHEMA_VERSION, 2);
  const backup = await fixture("v1.json");
  const name = nextDatabaseName("compat-indexeddb-v1");
  const request = indexedDB.open(name, 1);
  request.onupgradeneeded = () => createV1Schema(request.result);
  const legacy = await requestResult(request);
  const transaction = legacy.transaction(Object.keys(backup.data), "readwrite");
  for (const [store, records] of Object.entries(backup.data)) for (const record of records) transaction.objectStore(store).put(record);
  await transactionResult(transaction);
  legacy.close();

  const database = await CapitaleDatabase.open({ databaseName: name });
  assert.deepEqual(await exported(database), currentData(backup));
  assert.equal(assistantEnabled(await database.getAll(STORE.settings)), true);
  assert.equal((await database.getAll(STORE.plannedMovements)).length, 0);
  assert.equal((await database.getAll(STORE.recurringPlannedMovements)).length, 0);
  assert.ok((await database.getAllByIndex(STORE.plannedMovements, "by-occurrence")).length === 0);
  database.close();
});

test("rifiuta backup futuri o corrotti senza scrivere alcun dato", async () => {
  const database = await CapitaleDatabase.open({ databaseName: nextDatabaseName("compat-reject") });
  const existing = { id: "existing", kind: "income", amountCents: 1, categoryId: "income-other", date: "2026-11-30" };
  await database.put(STORE.movements, existing);
  const future = await fixture("v2.json"); future.formatVersion = 3;
  await assert.rejects(() => restoreBackup(database, future), /supportato/);
  const corrupt = await fixture("v2.json"); corrupt.data.plannedMovements[0].occurrenceKey = "non-coerente";
  await assert.rejects(() => restoreBackup(database, corrupt));
  assert.deepEqual(await database.get(STORE.movements, existing.id), existing);
  database.close();
});

test("annulla il ripristino se una scrittura IndexedDB fallisce dopo la validazione", async () => {
  const database = await CapitaleDatabase.open({ databaseName: nextDatabaseName("compat-atomic-write") });
  const existing = { id: "existing-write", kind: "income", amountCents: 7, categoryId: "income-other", date: "2026-11-30" };
  await database.put(STORE.movements, existing);
  const backup = await fixture("v1.json");
  const position = { ...backup.data.positions[0] };
  let reads = 0;
  Object.defineProperty(position, "name", { enumerable: true, get() { reads += 1; if (reads <= 4) return "Conto storico sintetico"; throw new Error("errore sintetico di scrittura"); } });
  backup.data.positions = [position];
  validateBackup(backup);
  await assert.rejects(() => restoreBackup(database, backup));
  assert.deepEqual(await database.get(STORE.movements, existing.id), existing);
  assert.equal(await database.get(STORE.positions, position.id), undefined);
  database.close();
});

function createV1Schema(database) {
  const positions = database.createObjectStore(STORE.positions, { keyPath: "id" }); positions.createIndex("by-status", "status"); positions.createIndex("by-type", "type");
  const snapshots = database.createObjectStore(STORE.snapshots, { keyPath: "id" }); snapshots.createIndex("by-effective-date", "effectiveDate");
  const snapshotItems = database.createObjectStore(STORE.snapshotItems, { keyPath: "id" }); snapshotItems.createIndex("by-snapshot", "snapshotId"); snapshotItems.createIndex("by-position", "positionId");
  const movements = database.createObjectStore(STORE.movements, { keyPath: "id" }); movements.createIndex("by-date", "date"); movements.createIndex("by-category", "categoryId"); movements.createIndex("by-kind", "kind");
  const categories = database.createObjectStore(STORE.categories, { keyPath: "id" }); categories.createIndex("by-kind", "kind"); categories.createIndex("by-expense-type", "expenseType");
  database.createObjectStore(STORE.settings, { keyPath: "key" }); database.createObjectStore(STORE.security, { keyPath: "key" });
}
function requestResult(request) { return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }
function transactionResult(transaction) { return new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onabort = () => reject(transaction.error); transaction.onerror = () => reject(transaction.error); }); }
