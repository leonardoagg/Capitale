import test from "node:test";
import assert from "node:assert/strict";
import { IDBFactory } from "fake-indexeddb";
import { createWebhookBackupSnapshot, restoreBackup, validateBackup } from "../js/backup/backup.js";
import { decryptBackup, encryptBackup } from "../js/backup/crypto.js";
import { CapitaleDatabase } from "../js/db/database.js";
import { STORE } from "../js/db/schema.js";
import { ASSISTANT_SETTING, assistantEnabled, balanceAfterMovement, isAssistantAccount, movementFromBalanceEdit } from "../js/domain/account-movement-assistant.js";
import { todayCivilDate } from "../js/domain/date.js";

const now = "2026-12-05T00:30:00.000Z";
const today = todayCivilDate(new Date(now));
const yesterday = "2026-12-03";
const createId = () => crypto.randomUUID();
const checking = { id: "bank", name: "Conto sintetico", type: "checking", status: "active", currentValueCents: 2_000, valuedOn: yesterday };
const cash = { ...checking, id: "wallet", name: "Contanti sintetici", type: "cash", currentValueCents: 5_000 };
const deposit = { ...checking, id: "deposit", name: "Deposito sintetico", type: "deposit", currentValueCents: 4_000 };
const expense = { id: "expense", kind: "expense", amountCents: 2_500, expenseType: "variable", categoryId: "expense-variable-groceries", date: yesterday };
const income = { id: "income", kind: "income", amountCents: 500, categoryId: "income-other", date: yesterday };

async function setup(t) {
  const indexedDB = new IDBFactory();
  const open = async () => {
    const db = await CapitaleDatabase.open({ indexedDB, now: () => new Date(now) });
    t.after(() => db.close());
    return db;
  };
  return { db: await open(), open };
}

test("differenze firmate per conti e contanti, esclusioni esplicite e aritmetica sicura", () => {
  for (const account of [checking, cash]) {
    assert.equal(isAssistantAccount(account), true);
    for (const [delta, kind] of [[121, "income"], [-239, "expense"]]) {
      const after = { ...account, currentValueCents: account.currentValueCents + delta };
      assert.deepEqual(movementFromBalanceEdit(account, after), { kind, amountCents: Math.abs(delta) });
    }
  }
  for (const type of ["deposit", "etf", "bond", "unknown"]) {
    const excluded = { ...checking, type };
    assert.equal(isAssistantAccount(excluded), false);
    assert.equal(movementFromBalanceEdit(excluded, { ...excluded, currentValueCents: 100 }), null);
  }
  assert.equal(isAssistantAccount({ ...checking, status: "archived" }), false);
  assert.equal(movementFromBalanceEdit(checking, { ...checking, type: "cash", currentValueCents: 100 }), null);
  assert.equal(movementFromBalanceEdit(undefined, checking), null);
  assert.equal(movementFromBalanceEdit(checking, { ...checking, name: "Nuovo nome" }), null);
  assert.equal(movementFromBalanceEdit({ ...checking, currentValueCents: -1 }, { ...checking, currentValueCents: Number.MAX_SAFE_INTEGER }), null);
  assert.deepEqual(balanceAfterMovement(checking.currentValueCents, expense), { deltaCents: -2_500, newValueCents: -500 });
  assert.throws(() => balanceAfterMovement(Number.MAX_SAFE_INTEGER, income), /intervallo/);
  assert.throws(() => balanceAfterMovement(0, { ...income, amountCents: 0 }), /non valido/);
  assert.throws(() => balanceAfterMovement(0, { ...income, amountCents: 1.1 }), /non valido/);
});

test("l’aggiornamento assistito produce una fotografia completa di oggi e una sola revisione atomica", async (t) => {
  const { db } = await setup(t);
  const oldSnapshot = { id: "storica", effectiveDate: yesterday, createdAt: "2026-12-03T08:30:00.000Z" };
  const oldItem = { id: "storica-banca", snapshotId: oldSnapshot.id, positionId: checking.id, type: checking.type, name: checking.name, valueCents: checking.currentValueCents };
  await db.saveWealthSnapshot({ positions: [checking, cash, deposit, { ...cash, id: "archived", status: "archived" }], snapshot: oldSnapshot, snapshotItems: [oldItem] });
  const revision = (await db.getWebhookBackupState()).revision;
  await db.put(STORE.movements, expense);
  assert.equal((await db.getWebhookBackupState()).revision, revision + 1);
  assert.equal((await db.get(STORE.positions, checking.id)).currentValueCents, 2_000);

  assert.deepEqual(await db.applyMovementToBalance({ expected: checking, movement: expense, now, createId }), { status: "saved" });
  let captured = await createWebhookBackupSnapshot(db);
  assert.equal(captured.webhook.revision, revision + 2);
  assert.deepEqual(captured.backup.data.movements, [expense]);
  const current = captured.backup.data.snapshots.find(({ effectiveDate }) => effectiveDate === today);
  assert.ok(current);
  const expectedItems = { bank: -500, deposit: 4_000, wallet: 5_000 };
  assert.deepEqual(Object.fromEntries(captured.backup.data.snapshotItems.filter(({ snapshotId }) => snapshotId === current.id).map(({ positionId, valueCents }) => [positionId, valueCents])), expectedItems);
  assert.deepEqual(await db.get(STORE.positions, checking.id), { ...checking, currentValueCents: -500, valuedOn: today, updatedAt: now });
  assert.deepEqual(await db.get(STORE.snapshots, oldSnapshot.id), oldSnapshot);
  assert.deepEqual(await db.get(STORE.snapshotItems, oldItem.id), oldItem);

  await db.put(STORE.movements, income);
  assert.deepEqual(await db.applyMovementToBalance({ expected: cash, movement: income, now, createId }), { status: "saved" });
  captured = await createWebhookBackupSnapshot(db);
  assert.equal(captured.webhook.revision, revision + 4);
  assert.deepEqual(captured.backup.data.movements, [expense, income]);
  assert.deepEqual(captured.backup.data.snapshots.find(({ id }) => id === current.id), current);
  assert.equal(captured.backup.data.snapshots.length, 2);
  assert.deepEqual(Object.fromEntries(captured.backup.data.snapshotItems.filter(({ snapshotId }) => snapshotId === current.id).map(({ positionId, valueCents }) => [positionId, valueCents])), { ...expectedItems, wallet: 5_500 });
  validateBackup(captured.backup);
});

test("rilegge saldo e tipologia tra connessioni e non applica una conferma concorrente due volte", async (t) => {
  const { db, open } = await setup(t);
  const other = await open();
  await db.put(STORE.positions, checking);
  const newer = { ...checking, currentValueCents: 3_000 };
  await other.put(STORE.positions, newer);
  const baseline = await db.readWebhookBackupSnapshot();
  const apply = (expected, database = db) => database.applyMovementToBalance({ expected, movement: income, now, createId });
  assert.deepEqual(await apply(checking), { status: "changed", account: newer });
  assert.deepEqual(await db.readWebhookBackupSnapshot(), baseline);
  const results = await Promise.all([apply(newer), apply(newer, other)]);
  assert.deepEqual(results.map(({ status }) => status).sort(), ["changed", "saved"]);
  const updated = await db.get(STORE.positions, checking.id);
  assert.equal(updated.currentValueCents, 3_500);
  assert.equal((await db.getWebhookBackupState()).revision, baseline.webhook.revision + 1);

  const changedType = { ...updated, type: "cash" };
  await other.put(STORE.positions, changedType);
  assert.deepEqual(await apply(updated), { status: "changed", account: changedType });
  for (const change of [{ status: "archived" }, { type: "deposit" }, null]) {
    if (change) await other.put(STORE.positions, { ...changedType, ...change });
    else await other.delete(STORE.positions, checking.id);
    const before = await db.readWebhookBackupSnapshot();
    assert.deepEqual(await apply(changedType), { status: "unavailable" });
    assert.deepEqual(await db.readWebhookBackupSnapshot(), before);
  }
});

test("il fallimento di una riga IndexedDB ripristina saldo, fotografia e revisione", async (t) => {
  const { db } = await setup(t);
  await db.saveCurrentPosition({ ...checking, updatedAt: now, valuedOn: today }, { createId });
  await db.saveCurrentPosition({ ...cash, updatedAt: now, valuedOn: today }, { createId });
  await db.put(STORE.movements, expense);
  const before = await db.readWebhookBackupSnapshot();
  await assert.rejects(() => db.applyMovementToBalance({ expected: checking, movement: expense, now, createId: () => "riga-duplicata" }));
  assert.deepEqual(await db.readWebhookBackupSnapshot(), before);
});

test("salva solo un movimento aggiuntivo valido e lascia intatto il saldo in caso di errore", async (t) => {
  const { db } = await setup(t);
  await db.put(STORE.positions, checking);
  const updated = { ...checking, currentValueCents: 500, valuedOn: today, updatedAt: now };
  assert.deepEqual(await db.saveCurrentPosition(updated, { editing: true, createId }), checking);
  const archived = { id: "archived", kind: "expense", expenseType: "variable", name: "Archiviata", archived: true };
  await db.put(STORE.categories, archived);
  const before = await db.readWebhookBackupSnapshot();
  for (const categoryId of ["missing", "income-other", "expense-fixed-rent", archived.id]) {
    await assert.rejects(() => db.addAssistedMovement({ ...expense, categoryId }), /categoria attiva/);
  }
  assert.deepEqual(await db.readWebhookBackupSnapshot(), before);
  const results = await Promise.allSettled([db.addAssistedMovement(expense), db.addAssistedMovement(expense)]);
  assert.deepEqual(results.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
  const after = await db.readWebhookBackupSnapshot();
  assert.equal(after.webhook.revision, before.webhook.revision + 1);
  assert.deepEqual(after.data, { ...before.data, movements: [expense] });
});

test("preferenza assente attiva, persistente ed esportabile senza revisione finanziaria", async (t) => {
  const { db, open } = await setup(t);
  assert.equal(assistantEnabled(await db.getAll(STORE.settings)), true);
  await db.put(STORE.positions, checking);
  const before = await db.readWebhookBackupSnapshot();
  const setting = { key: ASSISTANT_SETTING, value: false };
  await db.put(STORE.settings, setting);
  const reopened = await open();
  assert.equal(assistantEnabled(await reopened.getAll(STORE.settings)), false);
  const exported = await createWebhookBackupSnapshot(reopened);
  assert.deepEqual(exported.webhook, before.webhook);
  assert.deepEqual(exported.backup.data, { ...before.data, settings: [setting] });
  const password = "password-sintetica";
  const encrypted = await encryptBackup(exported.backup, password);
  const restored = await CapitaleDatabase.open({ indexedDB: new IDBFactory() });
  t.after(() => restored.close());
  await restoreBackup(restored, await decryptBackup(encrypted, password));
  assert.equal(assistantEnabled(await restored.getAll(STORE.settings)), false);
  await reopened.put(STORE.settings, { ...setting, value: true });
  assert.equal(assistantEnabled(await db.getAll(STORE.settings)), true);
  assert.deepEqual(await db.getWebhookBackupState(), before.webhook);
});
