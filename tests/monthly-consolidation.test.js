import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import "fake-indexeddb/auto";
import { IDBFactory, IDBObjectStore } from "fake-indexeddb";
import { createBackup, createConsolidationBackup, restoreBackup, restoreNeedsSafetyCopy } from "../js/backup/backup.js";
import { decryptBackup, encryptBackup } from "../js/backup/crypto.js";
import { CapitaleDatabase } from "../js/db/database.js";
import { defaultCategories, PLANNED_BEFORE_KEY, SAFETY_COPY_KEY, STORE } from "../js/db/schema.js";
import { monthlyWindow, nextMonthStart } from "../js/domain/monthly-consolidation.js";
import { calculateMonthlyBalancePeriod, calculateMonthlyHistory, calculateMonthlySummary } from "../js/domain/movements.js";
import { calculateInvestmentAnalysis, calculateWealthHistory } from "../js/domain/wealth.js";

const fixtures = new URL("./fixtures/backups/", import.meta.url);
const fixture = async (name) => JSON.parse(await readFile(new URL(name, fixtures), "utf8"));
const movement = (id, date, kind = "income", amountCents = 1_000) => ({
  id, date, kind, amountCents, categoryId: kind === "income" ? "income-other" : "expense-fixed-rent",
  ...(kind === "expense" ? { expenseType: "fixed" } : {})
});
const snapshot = (id, effectiveDate, time = "10:00") => ({ id, effectiveDate, createdAt: `${effectiveDate}T${time}:00.000Z` });
const template = { ...movement("rent", "2026-01-31", "expense"), startsOn: "2026-01-01", dayOfMonth: 31, active: true };
const position = { id: "bank", name: "Conto sintetico", type: "checking", status: "active", currentValueCents: 50000 };
const archived = { id: "bond", name: "Titolo sintetico", type: "bond", status: "archived", currentValueCents: 2000, investedCapitalCents: 1500 };

function historicalData() {
  const snapshots = [
    snapshot("first", "2026-09-10", "08:00"), snapshot("same-day", "2026-09-10"),
    snapshot("middle", "2026-09-16"), snapshot("last", "2026-09-24"),
    snapshot("single", "2024-02-29"), snapshot("pair-1", "2026-08-01"), snapshot("pair-2", "2026-08-24"),
    snapshot("oct-1", "2026-10-01"), snapshot("oct-2", "2026-10-14"), snapshot("oct-3", "2026-10-31")
  ];
  return {
    positions: [position, archived],
    snapshots,
    snapshotItems: snapshots.map((photo, index) => ({
      id: photo.id + "-bond", snapshotId: photo.id, positionId: archived.id, type: archived.type,
      name: archived.name, valueCents: 2000 + index * 100, investedCapitalCents: 1500, valuedOn: photo.effectiveDate
    })),
    movements: [
      movement("income-only", "2022-01-01", "income", 20),
      movement("out-only", "2026-07-12", "expense", 120),
      movement("even-income", "2026-08-08", "income", 1099), movement("even-expense", "2026-08-10", "expense", 1099),
      movement("september-income", "2026-09-01", "income", 1234), movement("september-expense", "2026-09-30", "expense", 1099),
      movement("active-oct", "2026-10-01"), movement("active-nov", "2026-11-15"), movement("active-dec", "2026-12-31")
    ],
    plannedMovements: [
      { ...movement("old-planned-rent", "2026-11-30", "expense"), recurringTemplateId: template.id,
        recurrenceMonth: "2026-11", occurrenceKey: "rent:2026-11" },
      movement("old-planned-income", "2025-03-07"), movement("planned-now", "2026-12-12"),
      movement("planned-next", "2027-01-03", "expense")
    ],
    recurringPlannedMovements: [template],
    categories: [...defaultCategories(), { id: "custom", name: "Sintetica", kind: "income", archived: true }],
    settings: [{ key: "privacy.hiddenAmounts", value: true }]
  };
}

async function setup(t, initialDate = new Date(2026, 11, 5, 12)) {
  const indexedDB = new IDBFactory();
  let time = initialDate;
  const open = async () => {
    const database = await CapitaleDatabase.open({ indexedDB, now: () => time });
    t.after(() => database.close());
    return database;
  };
  return { db: await open(), open, now: () => time, setDate: (date) => { time = date; } };
}

test("la finestra scatta alla mezzanotte locale e attraversa anni, febbraio bisestile e mesi corti", () => {
  for (const [time, currentMonth, firstActiveMonth] of [
    [new Date(2026, 11, 31, 23, 59, 59), "2026-12", "2026-10"],
    [new Date(2027, 0, 1, 0, 0), "2027-01", "2026-11"],
    [new Date(2024, 1, 29, 23, 59, 59), "2024-02", "2023-12"],
    [new Date(2024, 2, 1, 0, 0), "2024-03", "2024-01"],
    [new Date(2026, 3, 30, 23, 59, 59), "2026-04", "2026-02"]
  ]) {
    assert.deepEqual(monthlyWindow(time), { currentMonth, firstActiveMonth });
    assert.equal(nextMonthStart(time).getDate(), 1);
    assert.equal(nextMonthStart(time).getHours(), 0);
  }
  const moduleUrl = new URL("../js/domain/monthly-consolidation.js", import.meta.url);
  const script = `import { monthlyWindow } from "${moduleUrl}"; console.log(monthlyWindow(new Date("2027-01-01T04:30:00Z")).currentMonth);`;
  for (const [zone, month] of [["America/Los_Angeles", "2026-12"], ["Europe/Rome", "2027-01"], ["Pacific/Auckland", "2027-01"]]) {
    const output = execFileSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, TZ: zone } });
    assert.equal(output.toString().trim(), month);
  }
});

test("installazione vuota e archivio recente non producono scritture, richieste o revisioni", async (t) => {
  const { db } = await setup(t);
  for (const seed of [false, true]) {
    if (seed) {
      await db.put(STORE.movements, movement("recent", "2026-10-01"));
      await db.put(STORE.plannedMovements, movement("now", "2026-12-01"));
      await db.saveWealthSnapshot({ snapshot: snapshot("recent", "2026-12-01"), snapshotItems: [] });
    }
    const before = await db.readWebhookBackupSnapshot();
    assert.deepEqual(await db.consolidateMonthlyData(), { changed: false, pending: false });
    assert.deepEqual(await db.readWebhookBackupSnapshot(), before);
  }
});

test("consolida anni di dati, conserva le fotografie complete e lascia invariati i totali mensili e annuali", async (t) => {
  const { db, now, setDate } = await setup(t);
  await db.replaceExportedData(historicalData());
  const before = await db.readWebhookBackupSnapshot();
  const originalHistory = calculateMonthlyHistory(before.data.movements);
  assert.deepEqual(await db.consolidateMonthlyData(), { changed: true, pending: false });
  const after = await db.readWebhookBackupSnapshot();
  const { data } = after;
  assert.equal(after.webhook.revision, before.webhook.revision + 1);
  assert.deepEqual(data.monthlySummaries, [
    { id: "2022-01", incomeCents: 20, expenseCents: 0 },
    { id: "2024-02" },
    { id: "2026-07", incomeCents: 0, expenseCents: 120 },
    { id: "2026-08", incomeCents: 1099, expenseCents: 1099 },
    { id: "2026-09", incomeCents: 1234, expenseCents: 1099 }
  ]);
  assert.deepEqual(data.movements, before.data.movements.filter(({ id }) => id.startsWith("active")));
  const removed = new Set(["same-day", "middle"]);
  assert.deepEqual(data.snapshots, before.data.snapshots.filter(({ id }) => !removed.has(id)));
  assert.deepEqual(data.snapshotItems, before.data.snapshotItems.filter(({ snapshotId }) => !removed.has(snapshotId)));
  assert.equal(data.snapshotItems.every(({ snapshotId }) => data.snapshots.some(({ id }) => snapshotId === id)), true);
  assert.deepEqual(data.positions, before.data.positions);
  assert.deepEqual(data.categories, before.data.categories);
  assert.deepEqual(data.recurringPlannedMovements, before.data.recurringPlannedMovements);
  assert.deepEqual(data.plannedMovements.map(({ id }) => id), ["planned-next", "planned-now"]);
  const combined = calculateMonthlyHistory(data.movements, data.monthlySummaries);
  assert.deepEqual(combined, originalHistory);
  for (const period of ["2024", "2026", "all", "last1"]) {
    assert.deepEqual(calculateMonthlyBalancePeriod(combined, period, "2026-12"), calculateMonthlyBalancePeriod(originalHistory, period, "2026-12"));
  }
  assert.equal(calculateMonthlySummary(data.movements, "2026-09", data.monthlySummaries.at(-1)).byExpenseType, null);
  assert.equal(calculateMonthlySummary(data.movements, "2024-02", data.monthlySummaries[1]).balanceCents, null);
  const wealth = calculateWealthHistory(data.snapshots, data.snapshotItems);
  assert.deepEqual(wealth.map(({ id }) => id), ["single", "pair-1", "pair-2", "first", "last", "oct-1", "oct-2", "oct-3"]);
  assert.equal(calculateInvestmentAnalysis(data.snapshots, data.snapshotItems).history
    .find(({ effectiveDate }) => effectiveDate === "2026-09-24").investedCapitalCents, 1500);
  const backup = await createBackup(db, now());
  assert.equal(backup.data.movements.some(({ id }) => id === "september-income"), false);
  assert.equal(backup.data.snapshotItems.some(({ snapshotId }) => snapshotId === "middle"), false);
  assert.deepEqual(await db.consolidateMonthlyData(), { changed: false, pending: false });
  assert.deepEqual(await db.readWebhookBackupSnapshot(), after);

  setDate(new Date(2027, 0, 1, 0, 0));
  assert.equal((await db.consolidateMonthlyData()).changed, true);
  assert.deepEqual(await db.get(STORE.monthlySummaries, "2026-10"), { id: "2026-10", incomeCents: 1000, expenseCents: 0 });
  assert.equal(await db.get(STORE.snapshots, "oct-2"), undefined);
  assert.equal(await db.get(STORE.plannedMovements, "planned-now"), undefined);
  assert.ok(await db.get(STORE.plannedMovements, "planned-next"));
});

test("impedisce inserimenti, spostamenti, correzioni e assistenza anche dopo un arretramento dell’orologio", async (t) => {
  const { db, setDate } = await setup(t);
  await db.replaceExportedData(historicalData());
  await db.consolidateMonthlyData();
  const data = await db.readWebhookBackupSnapshot();
  setDate(new Date(2026, 8, 24, 12));
  for (const write of [
    () => db.put(STORE.movements, movement("backdated", "2026-09-24")),
    () => db.addAssistedMovement(movement("assisted", "2026-09-24")),
    () => db.put(STORE.movements, { ...data.data.movements[0], date: "2026-09-24" }),
    () => db.saveWealthSnapshot({ snapshot: snapshot("backdated", "2026-09-24"), snapshotItems: [] }),
    () => db.saveCurrentPosition({ ...position, updatedAt: new Date(2026, 8, 24, 12).toISOString() }, { editing: true, createId: () => "daily" }),
    () => db.updateWealthSnapshot({ snapshot: { ...data.data.snapshots.find(({ id }) => id === "last"), effectiveDate: "2026-09-23" }, snapshotItems: [] }),
    () => db.deleteWealthSnapshot("last"),
    () => db.delete(STORE.snapshots, "last"),
    () => db.delete(STORE.snapshotItems, "last-bond"),
    () => db.delete(STORE.monthlySummaries, "2026-09"),
    () => db.put(STORE.monthlySummaries, { id: "2026-09", incomeCents: 0, expenseCents: 0 })
  ]) await assert.rejects(write, /sola lettura|mese attivo/);
  assert.deepEqual(await db.readWebhookBackupSnapshot(), data);
  await db.clearAllData();
  await db.put(STORE.movements, movement("after-reset", "2026-09-24"));
});

test("mantiene le ricorrenze e impedisce duplicati dopo scadenza, eliminazione o registrazione", async (t) => {
  const { db, now, setDate } = await setup(t);
  await db.replaceExportedData(historicalData());
  await db.put(STORE.recurringPlannedMovements, { ...template, id: "disabled", active: false });
  await db.consolidateMonthlyData();
  let sequence = 0;
  const materialize = (month) => db.materializeRecurringPlannedMovements({ month, now: now().toISOString(), createId: () => `generated-${++sequence}` });
  const [december] = await materialize("2026-12");
  assert.equal(december.date, "2026-12-31");
  assert.deepEqual(await materialize("2026-12"), []);
  assert.deepEqual(await materialize("2027-01"), []);
  await db.registerPlannedMovement({ plannedId: december.id, movementId: "converted", now: now().toISOString() });
  assert.deepEqual(await materialize("2026-12"), []);
  setDate(new Date(2027, 1, 1, 10));
  await db.consolidateMonthlyData();
  const [february] = await materialize("2027-02");
  assert.equal(february.date, "2027-02-28");
  await db.delete(STORE.plannedMovements, february.id);
  assert.deepEqual(await materialize("2027-02"), []);
  setDate(new Date(2026, 10, 5, 10));
  assert.deepEqual(await materialize("2026-11"), []);
  assert.equal(await db.get(STORE.plannedMovements, "old-planned-rent"), undefined);
  assert.equal((await db.get(STORE.settings, PLANNED_BEFORE_KEY)).value, "2027-02");
  assert.equal((await db.get(STORE.movements, "converted")).amountCents, template.amountCents);
  assert.equal((await db.getAll(STORE.recurringPlannedMovements)).length, 2);
});

test("concorrenza tra schede e snapshot del backup vedono soltanto lo stato prima o dopo il commit", async (t) => {
  const { db, open } = await setup(t);
  await db.replaceExportedData(historicalData());
  const other = await open();
  const before = await db.readWebhookBackupSnapshot();
  const [first, second, captured] = await Promise.all([
    db.consolidateMonthlyData(), other.consolidateMonthlyData(), db.readWebhookBackupSnapshot()
  ]);
  assert.equal([first, second].filter(({ changed }) => changed).length, 1);
  const after = await other.readWebhookBackupSnapshot();
  assert.equal(after.webhook.revision, before.webhook.revision + 1);
  assert.deepEqual(captured, captured.webhook.revision === before.webhook.revision ? before : after);
});

test("un errore dopo l’accodamento delle cancellazioni ripristina dati, metadati e revisione", async (t) => {
  const { db } = await setup(t);
  await db.replaceExportedData(historicalData(), { needsSafetyCopy: true });
  const { safetyCopy } = await createConsolidationBackup(db);
  const before = await db.readWebhookBackupSnapshot();
  const original = IDBObjectStore.prototype.delete;
  IDBObjectStore.prototype.delete = function (id) {
    const request = original.call(this, id);
    if (this.name === STORE.snapshotItems) throw new Error("Interruzione sintetica");
    return request;
  };
  try { await assert.rejects(() => db.consolidateMonthlyData({ safetyCopy })); }
  finally { IDBObjectStore.prototype.delete = original; }
  assert.deepEqual(await db.readWebhookBackupSnapshot(), before);
  assert.equal((await db.consolidateMonthlyData({ safetyCopy })).changed, true);
});

test("totali fuori dai centesimi rappresentabili annullano l’intero consolidamento", async (t) => {
  const { db } = await setup(t);
  const data = historicalData();
  data.movements.push(movement("overflow", "2026-09-15", "income", Number.MAX_SAFE_INTEGER));
  await db.replaceExportedData(data);
  const before = await db.readWebhookBackupSnapshot();
  await assert.rejects(() => db.consolidateMonthlyData(), (error) => /intervallo sicuro/.test(error.cause?.message));
  assert.deepEqual(await db.readWebhookBackupSnapshot(), before);
});

for (const version of [1, 2]) {
  test(`un backup storico v${version} richiede la copia, valida la revisione e conserva i totali`, async (t) => {
    const { db, now } = await setup(t, new Date(2027, 8, 1, 12));
    const legacy = await fixture(`v${version}.json`);
    const original = structuredClone(legacy);
    assert.equal(restoreNeedsSafetyCopy(legacy, now()), true);
    await restoreBackup(db, await decryptBackup(await encryptBackup(legacy, "password-sintetica"), "password-sintetica"));
    const pending = await db.readWebhookBackupSnapshot();
    assert.deepEqual(await db.consolidateMonthlyData(), { changed: false, pending: true });
    assert.deepEqual(await db.readWebhookBackupSnapshot(), pending);
    const first = await createConsolidationBackup(db, now());
    assert.deepEqual(first.backup.data.movements, pending.data.movements);
    assert.deepEqual(first.backup.data.snapshots, pending.data.snapshots);
    assert.deepEqual(first.backup.data.snapshotItems, pending.data.snapshotItems);
    assert.deepEqual(first.backup.data.plannedMovements, pending.data.plannedMovements);
    assert.equal(first.backup.data.settings.find(({ key }) => key === SAFETY_COPY_KEY).value, true);
    await assert.rejects(() => db.delete(STORE.movements, pending.data.movements[0].id), /mese attivo/);
    await db.put(STORE.categories, { id: "new", name: "Nuova categoria", kind: "income", archived: false });
    await assert.rejects(() => db.consolidateMonthlyData({ safetyCopy: first.safetyCopy }), /archivio è cambiato/);
    assert.deepEqual(await db.getAll(STORE.movements), pending.data.movements);
    const second = await createConsolidationBackup(db, now());
    assert.equal((await db.consolidateMonthlyData({ safetyCopy: second.safetyCopy })).changed, true);
    assert.equal(await db.get(STORE.settings, SAFETY_COPY_KEY), undefined);
    assert.deepEqual(calculateMonthlyHistory([], await db.getAll(STORE.monthlySummaries)), calculateMonthlyHistory(pending.data.movements));
    assert.deepEqual(legacy, original);
  });
}

test("il file originale conservato autorizza il consolidamento dopo il ripristino", async (t) => {
  const { db } = await setup(t, new Date(2027, 8, 1, 12));
  await restoreBackup(db, await fixture("v2.json"), { originalFileKept: true });
  assert.deepEqual(await db.consolidateMonthlyData(), { changed: true, pending: false });
  assert.deepEqual(await db.get(STORE.monthlySummaries, "2026-11"), { id: "2026-11", incomeCents: 0, expenseCents: 12000 });
});

test("una copia preliminare v3 ripristina tutto e richiede una nuova conferma legata all’archivio", async (t) => {
  const { db, now } = await setup(t, new Date(2027, 8, 1, 12));
  await restoreBackup(db, await fixture("v2.json"));
  const { backup, safetyCopy } = await createConsolidationBackup(db, now());
  await db.clearAllData();
  await restoreBackup(db, backup);
  assert.deepEqual(await db.consolidateMonthlyData(), { changed: false, pending: true });
  assert.deepEqual((await createBackup(db, now())).data, backup.data);
  await assert.rejects(() => db.consolidateMonthlyData({ safetyCopy }), /archivio è cambiato/);
  const current = await createConsolidationBackup(db, now());
  assert.equal((await db.consolidateMonthlyData({ safetyCopy: current.safetyCopy })).changed, true);
});

test("fixture v3 JSON e cifrata mantengono lo storico e consolidano solo i periodi nuovi", async (t) => {
  const { db, now, setDate } = await setup(t);
  const json = await fixture("v3.json");
  const encrypted = await fixture("encrypted-v3.json");
  const decrypted = await decryptBackup(encrypted, "fixture-v3-password");
  assert.deepEqual(decrypted, json);
  for (const payload of [json, decrypted]) {
    setDate(new Date(2026, 11, 20, 12));
    await restoreBackup(db, payload);
    assert.equal((await db.consolidateMonthlyData()).changed, false);
    const exported = await createBackup(db, now());
    for (const [name, records] of Object.entries(payload.data)) {
      const byId = (rows) => rows.slice().sort((a, b) => (a.id ?? a.key).localeCompare(b.id ?? b.key));
      assert.deepEqual(byId(exported.data[name]), byId(records));
    }
    setDate(new Date(2027, 5, 1, 12));
    assert.deepEqual(await db.consolidateMonthlyData(), { changed: true, pending: false });
    const data = await db.exportData();
    assert.deepEqual(data.monthlySummaries.slice(0, json.data.monthlySummaries.length), json.data.monthlySummaries);
    assert.deepEqual(calculateMonthlyHistory(data.movements, data.monthlySummaries),
      calculateMonthlyHistory(json.data.movements, json.data.monthlySummaries));
    assert.deepEqual(data.plannedMovements, []);
    assert.deepEqual(data.movements, []);
    assert.deepEqual(await db.get(STORE.recurringPlannedMovements, "v2-template"), json.data.recurringPlannedMovements[0]);
  }
});

test("backup consolidati incoerenti e cifrati alterati non sostituiscono l’archivio", async (t) => {
  const { db } = await setup(t);
  const good = await fixture("v3.json");
  await restoreBackup(db, good);
  const before = await db.readWebhookBackupSnapshot();
  const corruptions = [
    (data) => { data.monthlySummaries[0].id = "2024-13"; },
    (data) => { data.monthlySummaries[0].incomeCents = -1; },
    (data) => { data.monthlySummaries.push(data.monthlySummaries[0]); },
    (data) => { data.monthlySummaries.push({ id: "2026-07" }); },
    (data) => { data.movements[0].date = "2026-09-01"; },
    (data) => { data.snapshots.push(snapshot("extra", "2026-09-01")); },
    (data) => { data.snapshotItems[0].snapshotId = "missing"; },
    (data) => { data.recurringPlannedMovements[0].lastGeneratedMonth = "2026-99"; },
    (data) => { data.plannedMovements[0].date = "2026-11-30"; }
  ];
  for (const corrupt of corruptions) {
    const bad = structuredClone(good);
    corrupt(bad.data);
    await assert.rejects(() => restoreBackup(db, bad));
    assert.deepEqual(await db.readWebhookBackupSnapshot(), before);
  }
  const encrypted = await fixture("encrypted-v3.json");
  await assert.rejects(() => decryptBackup(encrypted, "password-errata"));
  encrypted.ciphertext = (encrypted.ciphertext.startsWith("A") ? "B" : "A") + encrypted.ciphertext.slice(1);
  await assert.rejects(() => decryptBackup(encrypted, "fixture-v3-password"));
  assert.deepEqual(await db.readWebhookBackupSnapshot(), before);
});
