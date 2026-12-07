import test from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { CapitaleDatabase } from "../js/db/database.js";
import { STORE, defaultCategories } from "../js/db/schema.js";

function openDatabase(options = {}) {
  return CapitaleDatabase.open({ now: () => new Date(2026, 11, 5, 12), ...options });
}

test("crea schema, categorie iniziali e conserva dati dopo la riapertura", async () => {
  const database = await openDatabase();
  assert.equal((await database.getAll(STORE.categories)).length, defaultCategories().length);
  await database.put(STORE.settings, { key: "privacy.hiddenAmounts", value: true });
  database.close();
  const reopened = await openDatabase();
  assert.deepEqual(await reopened.get(STORE.settings, "privacy.hiddenAmounts"), { key: "privacy.hiddenAmounts", value: true });
  reopened.close();
});

test("CRUD di base conferma l'operazione solo dopo la transazione", async () => {
  const database = await openDatabase();
  await database.put(STORE.movements, { id: "movement-test", kind: "income", amountCents: 210000, categoryId: "income-salary", date: "2026-11-01" });
  assert.equal((await database.get(STORE.movements, "movement-test")).amountCents, 210000);
  await database.delete(STORE.movements, "movement-test");
  assert.equal(await database.get(STORE.movements, "movement-test"), undefined);
  database.close();
});

test("salva posizione, snapshot e righe storiche nella stessa transazione", async () => {
  const database = await openDatabase();
  await database.saveWealthSnapshot({
    positions: [{ id: "position-test", type: "etf", name: "ETF sintetico", status: "active", currentValueCents: 1300000, investedCapitalCents: 1200000 }],
    snapshot: { id: "snapshot-test", effectiveDate: "2026-11-27", createdAt: "2026-11-27T12:00:00.000Z" },
    snapshotItems: [{ id: "snapshot-item-test", snapshotId: "snapshot-test", positionId: "position-test", type: "etf", name: "ETF sintetico", valueCents: 1300000, investedCapitalCents: 1200000 }]
  });
  assert.equal((await database.get(STORE.positions, "position-test")).currentValueCents, 1300000);
  assert.equal((await database.get(STORE.snapshots, "snapshot-test")).effectiveDate, "2026-11-27");
  assert.equal((await database.getAllByIndex(STORE.snapshotItems, "by-snapshot", "snapshot-test")).length, 1);
  database.close();
});

test("sostituisce le righe della fotografia quando la stessa giornata viene aggiornata", async () => {
  const database = await openDatabase();
  await database.saveWealthSnapshot({ positions: [], snapshot: { id: "daily-snapshot", effectiveDate: "2026-11-27", createdAt: "2026-11-27T10:00:00.000Z" }, snapshotItems: [{ id: "old-item", snapshotId: "daily-snapshot", positionId: "p", type: "cash", name: "Vecchio", valueCents: 100 }] });
  await database.saveWealthSnapshot({ positions: [], replaceSnapshotId: "daily-snapshot", snapshot: { id: "daily-snapshot", effectiveDate: "2026-11-27", createdAt: "2026-11-27T10:00:00.000Z", updatedAt: "2026-11-27T11:00:00.000Z" }, snapshotItems: [{ id: "new-item", snapshotId: "daily-snapshot", positionId: "p", type: "cash", name: "Nuovo", valueCents: 200 }] });
  const items = await database.getAllByIndex(STORE.snapshotItems, "by-snapshot", "daily-snapshot");
  assert.deepEqual(items.map((item) => item.id), ["new-item"]);
  database.close();
});

test("conserva fotografie distinte della stessa data quando non viene richiesta una sostituzione", async () => {
  const database = await openDatabase();
  const first = { id: "same-day-first", effectiveDate: "2026-11-27", createdAt: "2026-11-27T08:00:00.000Z" };
  const second = { id: "same-day-second", effectiveDate: "2026-11-27", createdAt: "2026-11-27T18:00:00.000Z" };
  await database.saveWealthSnapshot({ positions: [], snapshot: first, snapshotItems: [{ id: "same-day-first-item", snapshotId: first.id, positionId: "same-day-position", type: "cash", name: "Mattina", valueCents: 100 }] });
  await database.saveWealthSnapshot({ positions: [], snapshot: second, snapshotItems: [{ id: "same-day-second-item", snapshotId: second.id, positionId: "same-day-position", type: "cash", name: "Sera", valueCents: 200 }] });
  assert.deepEqual((await database.getAll(STORE.snapshots)).filter((snapshot) => snapshot.id.startsWith("same-day-")).map((snapshot) => snapshot.id).sort(), [first.id, second.id]);
  database.close();
});

test("una vendita parziale manuale aggiorna patrimonio e fotografia senza creare movimenti", async () => {
  const database = await openDatabase();
  const position = { id: "partial-sale", type: "etf", name: "ETF sintetico", status: "active", currentValueCents: 100000, investedCapitalCents: 80000 };
  await database.saveWealthSnapshot({ positions: [position], snapshot: { id: "partial-sale-before", effectiveDate: "2026-11-26", createdAt: "2026-11-26T10:00:00.000Z" }, snapshotItems: [{ id: "partial-sale-before-item", snapshotId: "partial-sale-before", positionId: position.id, type: position.type, name: position.name, valueCents: 100000, investedCapitalCents: 80000 }] });
  const afterSale = { ...position, currentValueCents: 60000, investedCapitalCents: 48000 };
  await database.saveWealthSnapshot({ positions: [afterSale], snapshot: { id: "partial-sale-after", effectiveDate: "2026-11-27", createdAt: "2026-11-27T10:00:00.000Z" }, snapshotItems: [{ id: "partial-sale-after-item", snapshotId: "partial-sale-after", positionId: position.id, type: position.type, name: position.name, valueCents: 60000, investedCapitalCents: 48000 }] });
  assert.deepEqual(await database.get(STORE.positions, position.id), afterSale);
  assert.equal((await database.getAll(STORE.movements)).filter((movement) => movement.id.startsWith("partial-sale")).length, 0);
  database.close();
});

test("un errore nella fotografia annulla tutte le scritture patrimoniali", async () => {
  const database = await openDatabase();
  await assert.rejects(database.saveWealthSnapshot({
    positions: [{ id: "rollback-position", type: "cash", name: "Non persistente", status: "active", currentValueCents: 100 }],
    snapshot: { id: "rollback-snapshot", effectiveDate: "2026-11-27", createdAt: "2026-11-27T10:00:00.000Z" },
    snapshotItems: [{ snapshotId: "rollback-snapshot", positionId: "rollback-position", type: "cash", name: "Riga non valida", valueCents: 100 }]
  }));
  assert.equal(await database.get(STORE.positions, "rollback-position"), undefined);
  assert.equal(await database.get(STORE.snapshots, "rollback-snapshot"), undefined);
  database.close();
});

test("aggiornamento massivo salva tutti i valori in una sola fotografia giornaliera", async () => {
  const database = await openDatabase();
  const first = { id: "bulk-first", type: "checking", name: "Conto", status: "active", currentValueCents: 1000 };
  const second = { id: "bulk-second", type: "etf", name: "ETF", status: "active", currentValueCents: 2000, investedCapitalCents: 1500 };
  await database.saveWealthSnapshot({ positions: [first, second], snapshot: { id: "bulk-snapshot", effectiveDate: "2026-11-27", createdAt: "2026-11-27T10:00:00.000Z" }, snapshotItems: [{ id: "bulk-old", snapshotId: "bulk-snapshot", positionId: first.id, type: first.type, name: first.name, valueCents: 1000 }] });
  const changed = [{ ...first, currentValueCents: 1200 }, { ...second, currentValueCents: 2200, investedCapitalCents: 1600 }];
  await database.saveWealthSnapshot({ positions: changed, replaceSnapshotId: "bulk-snapshot", snapshot: { id: "bulk-snapshot", effectiveDate: "2026-11-27", createdAt: "2026-11-27T10:00:00.000Z", updatedAt: "2026-11-27T12:00:00.000Z" }, snapshotItems: changed.map((position) => ({ id: `bulk-${position.id}`, snapshotId: "bulk-snapshot", positionId: position.id, type: position.type, name: position.name, valueCents: position.currentValueCents, investedCapitalCents: position.investedCapitalCents })) });
  assert.equal((await database.get(STORE.snapshots, "bulk-snapshot")).updatedAt, "2026-11-27T12:00:00.000Z");
  assert.deepEqual((await database.getAllByIndex(STORE.snapshotItems, "by-snapshot", "bulk-snapshot")).map((item) => item.valueCents).sort(), [1200, 2200]);
  database.close();
});

test("cancella posizione e aggiorna atomicamente la fotografia del giorno", async () => {
  const database = await openDatabase();
  await database.put(STORE.positions, { id: "delete-position", type: "cash", name: "Da cancellare", status: "active", currentValueCents: 100 });
  await database.saveWealthSnapshot({ positions: [], snapshot: { id: "delete-snapshot", effectiveDate: "2026-11-27", createdAt: "2026-11-27T10:00:00.000Z" }, snapshotItems: [{ id: "delete-item", snapshotId: "delete-snapshot", positionId: "delete-position", type: "cash", name: "Da cancellare", valueCents: 100 }] });
  await database.deleteWealthPosition({ positionId: "delete-position", replaceSnapshotId: "delete-snapshot", snapshot: { id: "delete-snapshot", effectiveDate: "2026-11-27", createdAt: "2026-11-27T10:00:00.000Z" }, snapshotItems: [] });
  assert.equal(await database.get(STORE.positions, "delete-position"), undefined);
  assert.deepEqual(await database.getAllByIndex(STORE.snapshotItems, "by-snapshot", "delete-snapshot"), []);
  database.close();
});

test("archivia una posizione mantenendo lo storico e togliendola dalla fotografia corrente", async () => {
  const database = await openDatabase();
  const active = { id: "active-position", type: "cash", name: "Attiva", status: "active", currentValueCents: 100 };
  const archived = { id: "archived-position", type: "deposit", name: "Archiviata", status: "archived", currentValueCents: 200, archivedAt: "2026-11-27T12:00:00.000Z" };
  await database.saveWealthSnapshot({ positions: [active], snapshot: { id: "history-snapshot", effectiveDate: "2026-11-26", createdAt: "2026-11-26T12:00:00.000Z" }, snapshotItems: [{ id: "history-item", snapshotId: "history-snapshot", positionId: archived.id, type: archived.type, name: archived.name, valueCents: 200 }] });
  await database.saveWealthSnapshot({ positions: [archived], snapshot: { id: "current-snapshot", effectiveDate: "2026-11-27", createdAt: "2026-11-27T12:00:00.000Z" }, snapshotItems: [{ id: "current-item", snapshotId: "current-snapshot", positionId: active.id, type: active.type, name: active.name, valueCents: 100 }] });
  assert.equal((await database.get(STORE.positions, archived.id)).status, "archived");
  assert.equal((await database.getAllByIndex(STORE.snapshotItems, "by-snapshot", "history-snapshot")).length, 1);
  assert.deepEqual((await database.getAllByIndex(STORE.snapshotItems, "by-snapshot", "current-snapshot")).map((item) => item.positionId), [active.id]);
  database.close();
});

test("corregge una fotografia e i valori correnti nella stessa transazione", async () => {
  const database = await openDatabase();
  const position = { id: "correct-position", type: "etf", name: "ETF corretto", status: "active", currentValueCents: 1000, investedCapitalCents: 800, valuedOn: "2026-11-27" };
  const snapshot = { id: "correct-snapshot", effectiveDate: "2026-11-27", createdAt: "2026-11-27T10:00:00.000Z" };
  await database.saveWealthSnapshot({ positions: [position], snapshot, snapshotItems: [{ id: "correct-old-item", snapshotId: snapshot.id, positionId: position.id, type: "etf", name: position.name, valueCents: 1000, investedCapitalCents: 800 }] });
  await database.updateWealthSnapshot({
    snapshot: { ...snapshot, updatedAt: "2026-11-27T11:00:00.000Z" },
    positions: [{ ...position, currentValueCents: 1200, investedCapitalCents: 900, updatedAt: "2026-11-27T11:00:00.000Z" }],
    snapshotItems: [{ id: "correct-new-item", snapshotId: snapshot.id, positionId: position.id, type: "etf", name: position.name, valueCents: 1200, investedCapitalCents: 900 }]
  });
  assert.deepEqual(await database.get(STORE.positions, position.id), { ...position, currentValueCents: 1200, investedCapitalCents: 900, updatedAt: "2026-11-27T11:00:00.000Z" });
  assert.equal((await database.get(STORE.snapshots, snapshot.id)).updatedAt, "2026-11-27T11:00:00.000Z");
  assert.deepEqual((await database.getAllByIndex(STORE.snapshotItems, "by-snapshot", snapshot.id)).map((item) => item.id), ["correct-new-item"]);
  database.close();
});

test("elimina una fotografia e soltanto le sue righe storiche", async () => {
  const database = await openDatabase();
  await database.put(STORE.positions, { id: "retain-position", type: "cash", name: "Resta attuale", status: "active", currentValueCents: 500 });
  await database.saveWealthSnapshot({ positions: [], snapshot: { id: "remove-snapshot", effectiveDate: "2026-11-26", createdAt: "2026-11-26T10:00:00.000Z" }, snapshotItems: [{ id: "remove-item", snapshotId: "remove-snapshot", positionId: "retain-position", type: "cash", name: "Storico", valueCents: 400 }] });
  await database.deleteWealthSnapshot("remove-snapshot");
  assert.equal(await database.get(STORE.snapshots, "remove-snapshot"), undefined);
  assert.deepEqual(await database.getAllByIndex(STORE.snapshotItems, "by-snapshot", "remove-snapshot"), []);
  assert.equal((await database.get(STORE.positions, "retain-position")).currentValueCents, 500);
  database.close();
});

test("cancella tutti i dati e ripristina soltanto le categorie predefinite", async () => {
  const database = await openDatabase();
  await database.put(STORE.movements, { id: "erase-movement", kind: "income", amountCents: 1, categoryId: "income-other", date: "2026-11-27" });
  await database.put(STORE.security, { key: "pin", value: "test" });
  await database.clearAllData();
  assert.equal((await database.getAll(STORE.movements)).length, 0);
  assert.equal(await database.get(STORE.security, "pin"), undefined);
  assert.ok((await database.getAll(STORE.categories)).length > 0);
  database.close();
});

test("archivia una categoria senza eliminare i movimenti che la riferiscono", async () => {
  const database = await openDatabase();
  const category = { id: "custom-category", kind: "expense", expenseType: "variable", name: "Test", archived: false, builtIn: false };
  await database.put(STORE.categories, category);
  await database.put(STORE.movements, { id: "category-movement", kind: "expense", expenseType: "variable", categoryId: category.id, amountCents: 100, date: "2026-11-27" });
  await database.put(STORE.categories, { ...category, archived: true });
  assert.equal((await database.get(STORE.categories, category.id)).archived, true);
  assert.equal((await database.get(STORE.movements, "category-movement")).categoryId, category.id);
  database.close();
});

test("modifica ed elimina un movimento senza alterare le posizioni patrimoniali", async () => {
  const database = await openDatabase({ now: () => new Date(2027, 0, 5, 12) });
  const position = { id: "independent-position", type: "checking", name: "Conto indipendente", status: "active", currentValueCents: 50000 };
  await database.put(STORE.positions, position);
  const movement = { id: "independent-movement", kind: "expense", expenseType: "variable", amountCents: 1000, categoryId: "expense-variable-other", date: "2026-12-31" };
  await database.put(STORE.movements, movement);
  await database.put(STORE.movements, { ...movement, amountCents: 1500, date: "2027-01-01" });
  assert.deepEqual(await database.get(STORE.movements, movement.id), { ...movement, amountCents: 1500, date: "2027-01-01" });
  assert.deepEqual(await database.get(STORE.positions, position.id), position);
  await database.delete(STORE.movements, movement.id);
  assert.equal(await database.get(STORE.movements, movement.id), undefined);
  assert.deepEqual(await database.get(STORE.positions, position.id), position);
  database.close();
});

test("migra senza cancellare i dati esistenti e crea gli archivi dei previsti", async () => {
  const name = "capitale-migration-planned-test";
  const oldRequest = indexedDB.open(name, 1);
  oldRequest.onupgradeneeded = () => {
    const db = oldRequest.result;
    const positions = db.createObjectStore(STORE.positions, { keyPath: "id" }); positions.createIndex("by-status", "status"); positions.createIndex("by-type", "type");
    const snapshots = db.createObjectStore(STORE.snapshots, { keyPath: "id" }); snapshots.createIndex("by-effective-date", "effectiveDate");
    const snapshotItems = db.createObjectStore(STORE.snapshotItems, { keyPath: "id" }); snapshotItems.createIndex("by-snapshot", "snapshotId"); snapshotItems.createIndex("by-position", "positionId");
    const movements = db.createObjectStore(STORE.movements, { keyPath: "id" }); movements.createIndex("by-date", "date"); movements.createIndex("by-category", "categoryId"); movements.createIndex("by-kind", "kind");
    const categories = db.createObjectStore(STORE.categories, { keyPath: "id" }); categories.createIndex("by-kind", "kind"); categories.createIndex("by-expense-type", "expenseType");
    db.createObjectStore(STORE.settings, { keyPath: "key" }); db.createObjectStore(STORE.security, { keyPath: "key" });
  };
  const oldDb = await new Promise((resolve, reject) => { oldRequest.onsuccess = () => resolve(oldRequest.result); oldRequest.onerror = () => reject(oldRequest.error); });
  const tx = oldDb.transaction(STORE.movements, "readwrite"); tx.objectStore(STORE.movements).put({ id: "kept", kind: "income", amountCents: 1, categoryId: "income-other", date: "2026-01-01" });
  await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  oldDb.close();
  const migrated = await openDatabase({ databaseName: name });
  assert.equal((await migrated.get(STORE.movements, "kept")).amountCents, 1);
  assert.deepEqual(await migrated.getAll(STORE.plannedMovements), []);
  assert.deepEqual(await migrated.getAll(STORE.recurringPlannedMovements), []);
  migrated.close();
});

test("genera una sola istanza prevista corrente e la registra atomicamente", async () => {
  const database = await openDatabase({ databaseName: "capitale-planned-atomic-test", now: () => new Date(2026, 1, 28, 12) });
  await database.clearAllData();
  const template = { id: "monthly-rent", kind: "expense", amountCents: 90000, categoryId: "expense-fixed-rent", expenseType: "fixed", dayOfMonth: 31, startsOn: "2026-02-10", active: true, createdAt: "2026-02-10T10:00:00.000Z" };
  await database.put(STORE.recurringPlannedMovements, template);
  const createId = (() => { let count = 0; return () => `planned-${++count}`; })();
  const first = await database.materializeRecurringPlannedMovements({ month: "2026-02", now: "2026-02-10T10:00:00.000Z", createId });
  const second = await database.materializeRecurringPlannedMovements({ month: "2026-02", now: "2026-02-11T10:00:00.000Z", createId });
  const future = await database.materializeRecurringPlannedMovements({ month: "2026-03", now: "2026-02-11T10:00:00.000Z", createId });
  assert.equal(first.length, 1); assert.equal(second.length, 0); assert.equal(future.length, 0); assert.equal(first[0].date, "2026-02-28");
  await database.registerPlannedMovement({ plannedId: first[0].id, movementId: "registered-rent", now: "2026-02-28T09:00:00.000Z" });
  assert.equal(await database.get(STORE.plannedMovements, first[0].id), undefined);
  assert.deepEqual(await database.get(STORE.movements, "registered-rent"), { id: "registered-rent", kind: "expense", amountCents: 90000, categoryId: "expense-fixed-rent", date: "2026-02-28", description: undefined, createdAt: "2026-02-28T09:00:00.000Z", updatedAt: "2026-02-28T09:00:00.000Z", expenseType: "fixed" });
  assert.deepEqual(await database.get(STORE.recurringPlannedMovements, template.id), { ...template, lastGeneratedMonth: "2026-02" });
  database.close();
});
