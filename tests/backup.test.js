import test from "node:test";
import assert from "node:assert/strict";
import "fake-indexeddb/auto";
import { BACKUP_FORMAT_VERSION, createBackup, restoreBackup, validateBackup } from "../js/backup/backup.js";
import { decryptBackup, encryptBackup } from "../js/backup/crypto.js";
import { movementsCsv, plannedMovementsCsv, positionsCsv } from "../js/backup/csv.js";
import { createPinRecord, verifyPin } from "../js/security/pin.js";
import { CapitaleDatabase } from "../js/db/database.js";
import { STORE } from "../js/db/schema.js";

function openDatabase(options = {}) {
  return CapitaleDatabase.open({ now: () => new Date(2026, 11, 5, 12), ...options });
}

test("esporta e ripristina i dati senza esportare la sicurezza locale", async () => {
  const db = await openDatabase();
  await db.put(STORE.movements, { id: "backup-movement", kind: "income", amountCents: 100, categoryId: "income-other", date: "2026-11-27" });
  await db.put(STORE.security, { key: "pin", value: "non-esportabile" });
  const backup = await createBackup(db, new Date("2026-11-27T10:00:00.000Z"));
  assert.equal(backup.data.security, undefined);
  await db.delete(STORE.movements, "backup-movement");
  await restoreBackup(db, backup);
  assert.equal((await db.get(STORE.movements, "backup-movement")).amountCents, 100);
  assert.equal((await db.get(STORE.security, "pin")).value, "non-esportabile");
  db.close();
});

test("include previsti e ricorrenze nel backup senza confonderli con i registrati", async () => {
  const db = await openDatabase({ databaseName: "capitale-backup-planned-test", now: () => new Date(2026, 10, 30, 12) });
  await db.clearAllData();
  const template = { id: "backup-template", kind: "expense", amountCents: 1000, categoryId: "expense-fixed-bills", expenseType: "fixed", dayOfMonth: 31, startsOn: "2026-11-01", active: true };
  const planned = { id: "backup-planned", kind: "expense", amountCents: 1000, categoryId: "expense-fixed-bills", expenseType: "fixed", date: "2026-11-30", recurringTemplateId: template.id, recurrenceMonth: "2026-11", occurrenceKey: `${template.id}:2026-11` };
  await db.put(STORE.recurringPlannedMovements, template); await db.put(STORE.plannedMovements, planned);
  const backup = await createBackup(db, new Date("2026-11-30T10:00:00.000Z"));
  assert.equal(backup.formatVersion, BACKUP_FORMAT_VERSION); assert.deepEqual(backup.data[STORE.plannedMovements], [planned]);
  await db.clearAllData(); await restoreBackup(db, backup);
  assert.deepEqual(await db.get(STORE.plannedMovements, planned.id), planned);
  assert.deepEqual(await db.get(STORE.recurringPlannedMovements, template.id), template);
  assert.deepEqual(await db.getAll(STORE.movements), []);
  db.close();
});

test("rifiuta formati e identificatori duplicati", () => {
  assert.throws(() => validateBackup({ format: "altro" }));
  const data = Object.fromEntries(["positions", "snapshots", "snapshotItems", "movements", "categories", "settings"].map((store) => [store, []]));
  data.movements = [{ id: "same" }, { id: "same" }];
  assert.throws(() => validateBackup({ format: "capitale-backup", formatVersion: 1, createdAt: "2026-11-27T10:00:00.000Z", data }));
  assert.throws(() => validateBackup({ format: "capitale-backup", formatVersion: 99, createdAt: "2026-11-27T10:00:00.000Z", data }));
});

test("round-trip standard e cifrato ricostruisce i dati senza alterare la sicurezza locale", async () => {
  const source = await openDatabase({ databaseName: "capitale-backup-source-test" });
  const target = await openDatabase({ databaseName: "capitale-backup-target-test" });
  await source.clearAllData(); await target.clearAllData();
  const position = { id: "roundtrip-position", type: "etf", name: "ETF sintetico", status: "active", currentValueCents: 125000, investedCapitalCents: 100000 };
  const movement = { id: "roundtrip-movement", kind: "expense", expenseType: "variable", amountCents: 1234, categoryId: "expense-variable-other", date: "2026-11-27" };
  await source.put(STORE.positions, position); await source.put(STORE.movements, movement);
  await target.put(STORE.security, { key: "pin", verifier: "locale" });
  const backup = await createBackup(source, new Date("2026-11-27T10:00:00.000Z"));
  await restoreBackup(target, backup);
  assert.deepEqual(await target.get(STORE.positions, position.id), position);
  assert.deepEqual(await target.get(STORE.movements, movement.id), movement);
  assert.deepEqual(await target.get(STORE.security, "pin"), { key: "pin", verifier: "locale" });
  const encrypted = await encryptBackup(backup, "password-di-prova");
  await target.delete(STORE.movements, movement.id);
  await restoreBackup(target, await decryptBackup(encrypted, "password-di-prova"));
  assert.deepEqual(await target.get(STORE.movements, movement.id), movement);
  source.close(); target.close();
});

test("un ripristino non valido conserva intatti i dati esistenti", async () => {
  const db = await openDatabase({ databaseName: "capitale-backup-atomic-test" });
  await db.clearAllData();
  const existing = { id: "preserve-movement", kind: "income", amountCents: 100, categoryId: "income-other", date: "2026-11-27" };
  await db.put(STORE.movements, existing);
  const data = Object.fromEntries(["positions", "snapshots", "snapshotItems", "movements", "categories", "settings"].map((store) => [store, []]));
  data.movements = [{ id: "invalid", kind: "income", amountCents: 100, categoryId: "missing", date: "2026-11-27" }];
  await assert.rejects(() => restoreBackup(db, { format: "capitale-backup", formatVersion: 1, createdAt: "2026-11-27T10:00:00.000Z", data }));
  assert.deepEqual(await db.get(STORE.movements, existing.id), existing);
  db.close();
});

test("rifiuta riferimenti e record finanziari incoerenti prima del ripristino", () => {
  const data = Object.fromEntries(["positions", "snapshots", "snapshotItems", "movements", "categories", "settings"].map((store) => [store, []]));
  data.categories = [{ id: "income-other", kind: "income", expenseType: null, name: "Altro", archived: false }];
  data.movements = [{ id: "invalid-reference", kind: "income", amountCents: 100, categoryId: "missing", date: "2026-11-27" }];
  assert.throws(() => validateBackup({ format: "capitale-backup", formatVersion: 1, createdAt: "2026-11-27T10:00:00.000Z", data }), /Categoria movimento/);
  data.movements = [];
  data.snapshotItems = [{ id: "invalid-snapshot-item", snapshotId: "missing", positionId: "former-position", type: "cash", name: "Storico", valueCents: 100 }];
  assert.throws(() => validateBackup({ format: "capitale-backup", formatVersion: 1, createdAt: "2026-11-27T10:00:00.000Z", data }), /Riga storica/);
});

test("cifra e decifra il backup e rifiuta password o contenuto alterato", async () => {
  const data = Object.fromEntries(["positions", "snapshots", "snapshotItems", "movements", "categories", "settings"].map((store) => [store, []]));
  const backup = { format: "capitale-backup", formatVersion: 1, createdAt: "2026-11-27T10:00:00.000Z", data };
  const encrypted = await encryptBackup(backup, "password-di-prova");
  assert.equal((await decryptBackup(encrypted, "password-di-prova")).format, "capitale-backup");
  await assert.rejects(() => decryptBackup(encrypted, "password-errata"));
  encrypted.ciphertext = `${encrypted.ciphertext.slice(0, -2)}aa`;
  await assert.rejects(() => decryptBackup(encrypted, "password-di-prova"));
});

test("esporta CSV con separatore italiano e neutralizza formule", () => {
  const csv = movementsCsv([{ kind: "expense", expenseType: "fixed", amountCents: 1234, categoryId: "cat", date: "2026-11-27", description: "=1+1" }], [{ id: "cat", name: "Bollette" }]);
  assert.match(csv, /27\/11\/2026|2026-11-27/);
  assert.match(csv, /12,34/);
  assert.match(csv, /'=1\+1/);
  assert.match(positionsCsv([{ name: "=formula", type: "cash", status: "active", currentValueCents: 100 }]), /'=formula/);
  assert.match(plannedMovementsCsv([{ kind: "expense", expenseType: "fixed", amountCents: 1234, categoryId: "cat", date: "2026-11-30", recurringTemplateId: "rent", description: "=1+1" }], [{ id: "cat", name: "Bollette" }]), /Uscita prevista/);
});

test("conserva soltanto un verificatore del PIN", async () => {
  const record = await createPinRecord("1234");
  assert.equal(record.pin, undefined);
  assert.equal(await verifyPin("1234", record), true);
  assert.equal(await verifyPin("4321", record), false);
  await assert.rejects(() => createPinRecord("12"));
});
