import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import "fake-indexeddb/auto";
import { setTimeout as pause } from "node:timers/promises";
import { CapitaleDatabase } from "../js/db/database.js";
import { STORE } from "../js/db/schema.js";
import { ASSISTANT_SETTING } from "../js/domain/account-movement-assistant.js";
import { createBackup, restoreBackup } from "../js/backup/backup.js";
import { decryptBackup } from "../js/backup/crypto.js";
import { WebhookBackup } from "../js/backup/webhook.js";

const destination = "https://example.test/backup?token=simulato";
const password = "password-sintetica";
const initialTime = Date.parse("2026-12-02T10:00:00Z");
const movement = { id: "entrata", kind: "income", amountCents: 520, categoryId: "income-other", date: "2026-12-02" };
const category = { id: "categoria", kind: "income", expenseType: null, archived: false, name: "Categoria sintetica" };
const position = { id: "conto", type: "checking", name: "Conto sintetico", status: "active", currentValueCents: 1500 };
const snapshot = { id: "foto", effectiveDate: "2026-12-02", createdAt: new Date(initialTime).toISOString() };
const item = { id: "riga", snapshotId: snapshot.id, positionId: position.id, type: position.type, name: position.name, valueCents: 1500 };
const template = { id: "modello", kind: "income", amountCents: 900, categoryId: "income-other", active: true, dayOfMonth: 3, startsOn: "2026-12-01" };
let sequence = 0;

async function eventually(check) {
  for (let attempt = 0; attempt < 300; attempt += 1) {
    const value = await check();
    if (value) return value;
    await pause(5);
  }
  assert.fail("Condizione attesa non raggiunta.");
}

function mockLocks() {
  let tail = Promise.resolve();
  return { request(name, callback) {
    assert.equal(name, "capitale:automatic-webhook-backup");
    const result = tail.then(callback);
    tail = result.catch(() => {});
    return result;
  } };
}

async function setup(t, overrides = {}) {
  const name = `test-webhook-${++sequence}`;
  const queue = new Map();
  const calls = [];
  let time = initialTime;
  let online = true;
  let respond = () => new Response(null, { status: 204 });
  const locks = mockLocks();
  const options = {
    online: () => online,
    now: () => time,
    locks,
    fetch: async (url, request) => {
      calls.push({ url, ...request });
      return respond(request);
    },
    setTimer(callback, delay) {
      const id = Symbol();
      queue.set(id, { callback, due: time + delay });
      return id;
    },
    clearTimer: (id) => queue.delete(id),
    ...overrides
  };
  async function connect(onOpen) {
    const db = await CapitaleDatabase.open({ databaseName: name, now: () => new Date(time) });
    onOpen?.(db);
    const runner = new WebhookBackup(db, options);
    let status;
    const unsubscribe = runner.subscribe((view) => { status = view; });
    const close = () => { unsubscribe(); runner.stop(); db.close(); };
    t.after(close);
    await runner.start();
    return { db, runner, status: () => status, close };
  }
  const context = await connect();
  return {
    ...context, connect, calls, online: (next) => { online = next; },
    respond: (next) => { respond = next; },
    advance(ms) {
      time += ms;
      for (const [id, timer] of queue) {
        if (timer.due > time) continue;
        queue.delete(id);
        timer.callback();
      }
    },
    async configure(runner = context.runner) {
      await runner.setDestination(destination);
      await runner.setPassword(password);
      await runner.setEnabled(true);
      await runner.refresh();
    },
    async confirm(runner = context.runner, status = context.status) {
      await runner.refresh();
      const confirmation = status().confirmation;
      assert.ok(confirmation);
      await runner.sendNow(confirmation);
    }
  };
}

test("disattivato di default, configurazione riservata e primo invio esplicito, cifrato e ripristinabile da zero", async (t) => {
  const ctx = await setup(t);
  const { db, runner, calls, status } = ctx;
  assert.equal(status().status, "disabled");
  await db.put(STORE.movements, movement);
  await runner.wake();
  assert.equal(calls.length, 0);
  for (const url of ["http://example.test/backup", "https://nome:segreto@example.test/", "non-url", "https://"]) {
    await assert.rejects(() => runner.setDestination(url), /HTTPS/);
  }
  await ctx.configure();
  await runner.wake();
  assert.equal(status().status, "confirm");
  assert.doesNotMatch(JSON.stringify(status()), /esempio|example|token|password-sintetica/);
  assert.equal(calls.length, 0);
  await ctx.confirm();
  const [{ url, method, headers, body, credentials, mode, cache, redirect, referrerPolicy }] = calls;
  assert.equal(calls.length, 1);
  assert.deepEqual({ url, method, headers, credentials, mode, cache, redirect, referrerPolicy }, {
    url: destination, method: "POST", headers: { "Content-Type": "application/json" },
    credentials: "omit", mode: "cors", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer"
  });
  const envelope = JSON.parse(body);
  assert.deepEqual(Object.keys(envelope), ["format", "formatVersion", "algorithm", "kdf", "iv", "ciphertext"]);
  assert.equal(envelope.format, "capitale-encrypted-backup");
  assert.equal(envelope.formatVersion, 1);
  assert.equal(envelope.algorithm, "AES-256-GCM");
  assert.equal(envelope.kdf.iterations, 310000);
  assert.equal(status().status, "accepted");
  assert.equal(status().lastAcceptedAt, new Date(initialTime).toISOString());
  const manual = await createBackup(db);
  const decoded = await decryptBackup(envelope, password);
  assert.equal(decoded.formatVersion, manual.formatVersion);
  assert.deepEqual(decoded.data, manual.data);
  assert.doesNotMatch(JSON.stringify({ manual, decoded }), /example\.test|token=|password-sintetica|backup\.webhook/);
  assert.doesNotMatch(JSON.stringify(await db.getAll(STORE.security)), /password-sintetica/);
  const key = (await db.getWebhookBackupKey()).key;
  assert.equal(key.extractable, false);
  await assert.rejects(crypto.subtle.exportKey("raw", key));
  const restored = await CapitaleDatabase.open({ databaseName: "fresh-webhook-restore" });
  t.after(() => restored.close());
  await restoreBackup(restored, decoded);
  assert.deepEqual(await restored.get(STORE.movements, movement.id), movement);
  assert.equal((await restored.getWebhookBackupState()).enabled, undefined);
  assert.equal(await restored.getWebhookBackupKey(), undefined);

  await db.put(STORE.movements, { ...movement, amountCents: 530 });
  await eventually(() => calls.length === 2);
  await runner.wake();
  const next = JSON.parse(calls[1].body);
  assert.notEqual(next.kdf.salt, envelope.kdf.salt);
  assert.notEqual(next.iv, envelope.iv);
});

test("raggruppa posizione e fotografia, aggiornamento massivo, archiviazione e cancellazioni", async (t) => {
  const ctx = await setup(t);
  const { db, runner, calls } = ctx;
  const save = (next, amount) => db.saveWealthSnapshot({
    positions: [next], snapshot, snapshotItems: [{ ...item, valueCents: amount }], replaceSnapshotId: snapshot.id
  });
  await save(position, 1500);
  await ctx.configure();
  await ctx.confirm();
  await save({ ...position, currentValueCents: 2400 }, 2400);
  await eventually(() => calls.length === 2);
  await runner.wake();
  const revised = await decryptBackup(JSON.parse(calls[1].body), password);
  assert.equal(revised.data.positions[0].currentValueCents, 2400);
  assert.equal(revised.data.snapshotItems[0].valueCents, 2400);
  const rev = (await db.getWebhookBackupState()).revision;
  await save({ ...position, currentValueCents: 2400, updatedAt: "tecnico" }, 2400);
  await db.saveWealthSnapshot({ positions: [], snapshot, snapshotItems: [{ ...item, id: "id-rigenerato", valueCents: 2400 }], replaceSnapshotId: snapshot.id });
  await runner.wake();
  assert.equal((await db.getWebhookBackupState()).revision, rev);
  assert.equal(calls.length, 2);

  const other = { ...position, id: "deposito", type: "deposit", name: "Deposito", depositType: "free" };
  const otherItem = { ...item, id: "riga2", positionId: other.id, type: other.type, name: other.name };
  for (const change of [
    () => db.saveWealthSnapshot({
      positions: [{ ...position, currentValueCents: 3000 }, other],
      snapshot, replaceSnapshotId: snapshot.id, snapshotItems: [{ ...item, valueCents: 3000 }, otherItem]
    }),
    () => db.updateWealthSnapshot({ snapshot, snapshotItems: [{ ...item, valueCents: 2200 }, otherItem], positions: [{ ...position, currentValueCents: 2200 }] }),
    () => db.saveWealthSnapshot({
      positions: [{ ...position, currentValueCents: 2200, status: "archived" }],
      snapshot, replaceSnapshotId: snapshot.id, snapshotItems: [otherItem]
    }),
    () => db.deleteWealthPosition({ positionId: other.id, snapshot, replaceSnapshotId: snapshot.id, snapshotItems: [] }),
    () => db.deleteWealthSnapshot(snapshot.id)
  ]) {
    const count = calls.length;
    const before = (await db.getWebhookBackupState()).revision;
    await change();
    await eventually(() => calls.length === count + 1);
    await runner.wake();
    assert.equal(calls.length, count + 1);
    assert.equal((await db.getWebhookBackupState()).revision, before + 1);
  }
});

test("invia le conferme dell’assistente con revisioni distinte e ritenta offline con la fotografia atomica", async (t) => {
  const ctx = await setup(t);
  const { db, runner, calls } = ctx;
  const now = new Date(initialTime).toISOString();
  const createId = () => crypto.randomUUID();
  const other = { ...position, id: "deposito", type: "deposit", name: "Deposito sintetico" };
  await db.saveCurrentPosition({ ...position, updatedAt: now }, { createId });
  await db.saveCurrentPosition({ ...other, updatedAt: now }, { createId });
  await ctx.configure();
  await ctx.confirm();
  const { revision } = await db.getWebhookBackupState();

  const edited = { ...position, currentValueCents: 2_020, updatedAt: now };
  await db.saveCurrentPosition(edited, { editing: true, createId });
  await eventually(() => calls.length === 2);
  await runner.wake();
  assert.equal((await db.getWebhookBackupState()).revision, revision + 1);
  const first = (await decryptBackup(JSON.parse(calls[1].body), password)).data;
  assert.deepEqual(first.movements, []);
  assert.equal(first.snapshotItems.find(({ positionId }) => positionId === edited.id).valueCents, 2_020);

  await db.addAssistedMovement(movement);
  await eventually(() => calls.length === 3);
  await runner.wake();
  assert.equal((await db.getWebhookBackupState()).revision, revision + 2);
  const added = (await decryptBackup(JSON.parse(calls[2].body), password)).data;
  assert.deepEqual({ ...added, movements: [] }, first);
  assert.deepEqual(added.movements, [movement]);

  ctx.online(false);
  const registered = { ...movement, id: "entrata-offline", date: "2026-11-18" };
  await db.put(STORE.movements, registered);
  assert.deepEqual(await db.applyMovementToBalance({ expected: edited, movement: registered, now, createId }), { status: "saved" });
  await runner.wake();
  assert.equal(calls.length, 3);
  assert.equal((await db.getWebhookBackupState()).revision, revision + 4);
  assert.equal(ctx.status().pending, true);

  ctx.online(true);
  await runner.wake();
  await eventually(() => calls.length === 4);
  const updated = (await decryptBackup(JSON.parse(calls[3].body), password)).data;
  assert.deepEqual(updated.movements, [movement, registered]);
  assert.deepEqual(Object.fromEntries(updated.snapshotItems.map(({ positionId, valueCents }) => [positionId, valueCents])), {
    [position.id]: 2_540, [other.id]: other.currentValueCents
  });
  const before = await db.getWebhookBackupState();
  await db.put(STORE.settings, { key: ASSISTANT_SETTING, value: false });
  await runner.wake();
  assert.equal(calls.length, 4);
  assert.equal((await db.getWebhookBackupState()).revision, before.revision);
});

test("intercetta movimenti, previsti, categorie, ricorrenze e registrazione soltanto a commit riuscito", async (t) => {
  const ctx = await setup(t);
  const { db, runner, calls } = ctx;
  await db.put(STORE.movements, movement);
  await ctx.configure();
  await ctx.confirm();
  const materialize = { month: "2026-12", now: new Date(initialTime).toISOString(), createId: () => "istanza" };
  async function change(action) {
    const count = calls.length;
    const { revision } = await db.getWebhookBackupState();
    await action();
    await eventually(() => calls.length === count + 1);
    await runner.wake();
    assert.equal(calls.length, count + 1);
    assert.equal((await db.getWebhookBackupState()).revision, revision + 1);
    return JSON.parse(calls[count].body);
  }
  const planned = { ...movement, id: "una-tantum" };
  await change(() => db.put(STORE.movements, { ...movement, amountCents: 1000 }));
  await change(() => db.put(STORE.movements, { ...movement, id: "seconda-entrata" }));
  await change(() => db.delete(STORE.movements, "seconda-entrata"));
  await change(() => db.put(STORE.categories, category));
  await change(() => db.put(STORE.categories, { ...category, name: "Rinominata", archived: true }));
  await change(() => db.put(STORE.categories, { ...category, name: "Rinominata", archived: false }));
  await change(() => db.put(STORE.plannedMovements, planned));
  await change(() => db.put(STORE.plannedMovements, { ...planned, amountCents: 1800 }));
  await change(() => db.delete(STORE.plannedMovements, planned.id));

  const compound = await change(() => db.saveRecurringPlannedMovement(template, materialize));
  const data = (await decryptBackup(compound, password)).data;
  assert.equal(data.recurringPlannedMovements[0].id, template.id);
  assert.equal(data.plannedMovements[0].id, "istanza");
  const count = calls.length;
  const { revision } = await db.getWebhookBackupState();
  await db.materializeRecurringPlannedMovements(materialize);
  await assert.rejects(() => db.registerPlannedMovement({ plannedId: "istanza", movementId: movement.id }));
  await assert.rejects(() => db.saveWealthSnapshot({ positions: [position], snapshot, snapshotItems: [{}] }));
  await assert.rejects(() => db.saveRecurringPlannedMovement({ ...template, id: "fallita" }, materialize));
  await db.delete(STORE.movements, "inesistente");
  await db.put(STORE.settings, { key: "privacy.hiddenAmounts", value: true });
  await db.put(STORE.settings, { key: "backup.lastExportPreparedAt", value: "tecnico" });
  await db.put(STORE.security, { key: "pin", value: "sintetico" });
  await runner.wake();
  assert.equal(calls.length, count);
  assert.equal((await db.getWebhookBackupState()).revision, revision);
  assert.equal(await db.get(STORE.positions, position.id), undefined);
  assert.equal(await db.get(STORE.recurringPlannedMovements, "fallita"), undefined);

  await change(() => db.put(STORE.recurringPlannedMovements, { ...template, amountCents: 901 }));
  const withRemovedTemplate = await change(() => db.delete(STORE.recurringPlannedMovements, template.id));
  const historical = await decryptBackup(withRemovedTemplate, password);
  assert.deepEqual(historical.data.recurringPlannedMovements, []);
  assert.equal(historical.data.plannedMovements[0].recurringTemplateId, template.id);
  const registered = await change(() => db.registerPlannedMovement({ plannedId: "istanza", movementId: "registrata" }));
  const after = (await decryptBackup(registered, password)).data;
  assert.equal(after.plannedMovements.length, 0);
  assert.equal(after.movements.find(({ id }) => id === "registrata")?.amountCents, template.amountCents);
  await change(() => db.put(STORE.recurringPlannedMovements, { ...template, id: "automatica" }));
  await change(() => db.materializeRecurringPlannedMovements({ ...materialize, createId: () => "generata" }));
});

test("accoda offline, conserva revisione e chiave dopo riapertura e deduplica dati tornati allo stato inviato", async (t) => {
  const ctx = await setup(t);
  const { db, runner, calls } = ctx;
  await db.put(STORE.movements, movement);
  await ctx.configure();
  await ctx.confirm();
  ctx.online(false);
  await db.put(STORE.movements, { ...movement, amountCents: 600 });
  await db.put(STORE.movements, { ...movement, amountCents: 700 });
  await runner.wake();
  assert.equal(calls.length, 1);
  assert.equal(ctx.status().status, "offline");
  assert.equal(ctx.status().pending, true);
  ctx.close();

  ctx.online(true);
  const reopened = await ctx.connect();
  assert.equal(calls.length, 2);
  const newest = await decryptBackup(JSON.parse(calls[1].body), password);
  assert.equal(newest.data.movements[0].amountCents, 700);
  assert.equal(reopened.status().pending, false);

  ctx.online(false);
  await reopened.db.put(STORE.movements, { ...movement, amountCents: 999 });
  await reopened.db.put(STORE.movements, { ...movement, amountCents: 700, updatedAt: "nuovo timestamp" });
  await reopened.runner.wake();
  assert.equal(reopened.status().pending, true);
  ctx.online(true);
  await reopened.runner.wake();
  assert.equal(reopened.status().pending, false);
  await reopened.runner.sendNow();
  assert.equal(calls.length, 2);
});

test("una sola richiesta tra schede, con snapshot nuovo dopo una modifica avvenuta durante l'invio", async (t) => {
  const ctx = await setup(t);
  const { db, runner, calls } = ctx;
  const second = await ctx.connect();
  let resolveFirst;
  ctx.respond(() => new Promise((resolve) => { resolveFirst = resolve; }));
  await db.put(STORE.movements, movement);
  await ctx.configure();
  const firstSend = ctx.confirm();
  await eventually(() => resolveFirst);
  await second.db.put(STORE.movements, { ...movement, amountCents: 3929 });
  const secondSend = second.runner.wake();
  await pause(25);
  assert.equal(calls.length, 1);
  ctx.respond(() => new Response(null, { status: 201 }));
  resolveFirst(new Response(null, { status: 204 }));
  await Promise.all([firstSend, secondSend]);
  assert.equal(calls.length, 2);
  const [first, last] = await Promise.all(calls.map(({ body }) => decryptBackup(JSON.parse(body), password)));
  assert.equal(first.data.movements[0].amountCents, 520);
  assert.equal(last.data.movements[0].amountCents, 3929);
  await runner.wake();
  assert.equal(calls.length, 2);
  assert.equal(ctx.status().pending, false);
});

test("gestisce HTTP, payload e rete senza esporre dettagli e applica backoff progressivo", async (t) => {
  const ctx = await setup(t);
  const { db, runner, calls, status } = ctx;
  await db.put(STORE.movements, movement);
  await ctx.configure();
  ctx.respond(() => new Response(null, { status: 503 }));
  await ctx.confirm();
  assert.equal(status().status, "http");
  assert.equal(calls.length, 1);
  const old = await db.getWebhookBackupState();
  assert.equal(old.failure.retryAt - initialTime, 15_000);
  assert.equal(status().lastAcceptedAt, null);
  await db.put(STORE.movements, { ...movement, amountCents: 800 });
  await runner.wake();
  ctx.advance(14_999);
  await runner.wake();
  assert.equal(calls.length, 1);
  ctx.respond(() => new Response(null, { status: 413 }));
  ctx.advance(1);
  await runner.wake();
  assert.equal(calls.length, 2);
  assert.equal(status().status, "too-large");
  assert.equal(status().pending, true);
  assert.equal((await db.getWebhookBackupState()).failure.retryAt - old.failure.retryAt, 30_000);
  const log = t.mock.method(console, "error", () => {});
  const warn = t.mock.method(console, "warn", () => {});
  for (const failure of ["CORS", "TLS", "redirect", "rete"]) {
    ctx.respond(() => { throw new TypeError(`${failure} ${destination}`); });
    await runner.sendNow();
    assert.equal(status().status, "network");
  }
  assert.equal(log.mock.callCount(), 0);
  assert.equal(warn.mock.callCount(), 0);
  assert.doesNotMatch(JSON.stringify((await db.getWebhookBackupState()).failure), /example|token|TLS|CORS/);

  ctx.respond(() => new Response(null, { status: 204 }));
  await runner.sendNow();
  assert.equal(status().status, "accepted");
  const data = (await decryptBackup(JSON.parse(calls.at(-1).body), password)).data;
  assert.equal(data.movements[0].amountCents, 800);
});

test("annulla su timeout e accetta un 2xx vuoto al nuovo tentativo", async (t) => {
  const ctx = await setup(t, { timeout: 500 });
  await ctx.db.put(STORE.movements, movement);
  await ctx.configure();
  ctx.respond(({ signal }) => new Promise((resolve, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  }));
  const sending = ctx.confirm();
  await eventually(() => ctx.calls.length === 1);
  ctx.advance(500);
  await sending;
  assert.equal(ctx.calls[0].signal.aborted, true);
  assert.equal(ctx.status().status, "timeout");
  ctx.respond(() => new Response(null, { status: 204 }));
  ctx.advance(15_000);
  await ctx.runner.wake();
  assert.equal(ctx.status().status, "accepted");
});

test("conferma nuove destinazioni e ripristino, protegge archivio iniziale e cancellazione completa", async (t) => {
  const ctx = await setup(t);
  const { db, runner, calls, status } = ctx;
  await ctx.configure();
  await ctx.confirm();
  assert.equal(calls.length, 0);
  assert.equal(status().status, "empty");

  await db.put(STORE.movements, movement);
  await eventually(() => calls.length === 1);
  await runner.wake();
  const old = await db.getWebhookBackupState();
  await runner.setDestination("https://altro.example.test/archivio");
  await runner.wake();
  assert.equal(calls.length, 1);
  assert.equal(status().lastAcceptedAt, null);
  assert.ok(status().confirmation);
  await assert.rejects(runner.sendNow({ configId: old.configId, restoreRevision: 0 }), /Conferma/);
  await ctx.confirm();
  assert.equal(calls.at(-1).url, "https://altro.example.test/archivio");

  const standard = JSON.parse(await readFile(new URL("./fixtures/backups/v1.json", import.meta.url), "utf8"));
  await restoreBackup(db, standard);
  await runner.wake();
  assert.equal(calls.length, 2);
  assert.equal(status().status, "confirm-restore");
  const categoryId = standard.data.categories.find(({ kind }) => kind === "income").id;
  await db.put(STORE.movements, { ...movement, amountCents: 1200, categoryId });
  await runner.wake();
  assert.equal(calls.length, 2);
  await ctx.confirm();
  assert.equal(calls.length, 3);

  await db.clearAllData();
  await runner.wake();
  assert.equal(status().status, "disabled");
  assert.equal(calls.length, 3);
  assert.equal(await runner.getDestination(), "");
  assert.equal(await db.getWebhookBackupKey(), undefined);
});

test("in un browser che non persiste CryptoKey lo sblocco di sessione verifica la password e ritenta", async (t) => {
  const configureCloneFailure = (db) => {
    const original = db.updateWebhookBackupState.bind(db);
    db.updateWebhookBackupState = (update, options) => {
      if (options?.encryptionKey?.key) return Promise.reject(new DOMException("Mock", "DataCloneError"));
      return original(update, options);
    };
  };
  const ctx = await setup(t);
  configureCloneFailure(ctx.db);
  await ctx.db.put(STORE.movements, movement);
  await ctx.configure();
  assert.equal(ctx.status().sessionOnly, true);
  assert.equal(await ctx.db.getWebhookBackupKey(), undefined);
  await ctx.confirm();
  assert.equal(ctx.calls.length, 1);

  ctx.online(false);
  await ctx.db.put(STORE.movements, { ...movement, amountCents: 701 });
  await ctx.runner.wake();
  ctx.close();
  ctx.online(true);
  const reopened = await ctx.connect();
  assert.equal(reopened.status().status, "locked");
  assert.equal(ctx.calls.length, 1);
  await assert.rejects(reopened.runner.unlock("password-inesatta"));
  await reopened.runner.unlock(password);
  assert.equal(ctx.calls.length, 2);
  assert.equal(reopened.status().status, "accepted");
  assert.equal((await decryptBackup(JSON.parse(ctx.calls[1].body), password)).data.movements[0].amountCents, 701);
});

test("una sola revisione di consolidamento accoda il backup completo, anche con webhook offline o in errore", async (t) => {
  const ctx = await setup(t);
  const { db, calls, runner } = ctx;
  await db.put(STORE.movements, movement);
  await db.put(STORE.plannedMovements, { ...movement, id: "previsto-scaduto" });
  await ctx.configure();
  await ctx.confirm();
  const before = await db.getWebhookBackupState();

  ctx.online(false);
  ctx.advance(Date.parse("2027-03-01T10:00:00Z") - initialTime);
  assert.deepEqual(await db.consolidateMonthlyData(), { changed: true, pending: false });
  await runner.wake();
  assert.equal(calls.length, 1);
  assert.equal(ctx.status().status, "offline");
  assert.equal((await db.getWebhookBackupState()).revision, before.revision + 1);
  assert.equal(await db.get(STORE.movements, movement.id), undefined);
  assert.equal(await db.get(STORE.plannedMovements, "previsto-scaduto"), undefined);

  ctx.respond(() => new Response(null, { status: 503 }));
  ctx.online(true);
  await runner.wake();
  assert.equal(calls.length, 2);
  assert.equal(ctx.status().pending, true);
  assert.equal((await db.getWebhookBackupState()).failure.code, "http");
  for (const call of calls.slice(1)) {
    const { data } = await decryptBackup(JSON.parse(call.body), password);
    assert.deepEqual(data.monthlySummaries, [{ id: "2026-12", incomeCents: movement.amountCents, expenseCents: 0 }]);
    assert.deepEqual(data.movements, []);
    assert.deepEqual(data.plannedMovements, []);
  }
  ctx.respond(() => new Response(null, { status: 204 }));
  ctx.advance(60_000);
  await runner.wake();
  assert.equal(calls.length, 3);
  assert.equal(ctx.status().pending, false);
  assert.deepEqual(await db.consolidateMonthlyData(), { changed: false, pending: false });
  await runner.wake();
  assert.equal(calls.length, 3);
});
