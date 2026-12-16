import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import { IDBFactory } from "fake-indexeddb";
import "fake-indexeddb/auto";
import { JSDOM } from "jsdom";
import { CapitaleDatabase } from "../js/db/database.js";
import { STORE } from "../js/db/schema.js";
import { ASSISTANT_SETTING } from "../js/domain/account-movement-assistant.js";
import { shiftMonth, todayCivilDate } from "../js/domain/date.js";
import { renderShell } from "../js/ui/shell.js";
import { APP_VERSION } from "../js/app-version.js";

const checking = { id: "bank", name: "Conto sintetico", type: "checking", status: "active", currentValueCents: 2_000 };
const cash = { ...checking, id: "cash", name: "Contanti sintetici", type: "cash", currentValueCents: 7_000 };
const deposit = { ...checking, id: "deposit", name: "Deposito sintetico", type: "deposit", depositType: "locked" };
const expense = { id: "uscita", kind: "expense", amountCents: 3_000, categoryId: "expense-variable-groceries", expenseType: "variable", date: todayCivilDate() };
const priorDate = `${shiftMonth(todayCivilDate().slice(0, 7), -1)}-09`;

async function waitFor(check) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const result = await check();
    if (result) return result;
    await pause(5);
  }
  assert.fail("La schermata o la scrittura attesa non è arrivata.");
}

async function setup(t, { positions = [checking, cash, deposit], prepare = async () => {} } = {}) {
  const indexedDB = new IDBFactory();
  let db = await CapitaleDatabase.open({ indexedDB });
  t.after(() => db.close());
  for (const position of positions) await db.put(STORE.positions, position);
  await prepare(db);

  let dom;
  const mount = async () => {
    dom?.window.close();
    dom = new JSDOM("<main id='app'></main>", { pretendToBeVisual: true });
    Object.assign(globalThis, { document: dom.window.document, window: dom.window });
    // jsdom non implementa il top layer. La gestione nativa del dialogo è collaudata nel browser.
    dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute("open", ""); };
    dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute("open"); };
    dom.window.confirm = () => true;
    dom.window.scrollTo = () => {};
    assert.equal(await renderShell(document.querySelector("#app"), { database: db }), true);
  };
  t.after(() => {
    dom.window.close();
    delete globalThis.document;
    delete globalThis.window;
  });
  await mount();

  const find = (selector, root = document) => {
    const node = root.querySelector(selector);
    assert.ok(node, selector);
    return node;
  };
  const button = (label, root = document) => find(`button[aria-label="${label}"]`, root);
  const click = (label, root) => button(label, root).click();
  const field = (name, root = document) => find(`[name="${name}"]`, root);
  const change = (node) => node.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  const fill = (name, value, root) => {
    const node = field(name, root);
    node.value = value;
    change(node);
    return node;
  };
  const submit = (form) => form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
  const dialog = () => find(".assistant-dialog[open]");
  const closeByEscape = () => dialog().dispatchEvent(new dom.window.Event("cancel", { cancelable: true }));
  const noProposal = () => assert.equal(document.querySelector(".assistant-dialog"), null);

  return {
    get db() { return db; },
    async reopen() { db.close(); db = await CapitaleDatabase.open({ indexedDB }); await mount(); },
    find, button, click, field, fill, change, submit, dialog, closeByEscape, noProposal,
    async finish(form) { submit(form); await waitFor(() => !form.isConnected); },
    beginPosition(name) {
      click("Patrimonio");
      click(`Dettagli ${name}`);
      click(`Modifica ${name}`);
      return find(".position-form");
    },
    beginMovement({ kind = "expense", amount = "30", planned = false, date = todayCivilDate() } = {}) {
      click("Movimenti");
      click(planned ? "Mostra movimenti previsti" : "Mostra movimenti registrati");
      click(planned ? "Nuovo movimento previsto" : "Nuovo movimento");
      const form = find(".modal-panel form");
      fill("kind", kind, form);
      if (kind === "expense") {
        fill("expenseType", "variable", form);
        fill("category", "expense-variable-groceries", form);
      } else {
        fill("category", "income-other", form);
      }
      fill("amount", amount, form);
      fill("date", date, form);
      return form;
    },
    async selectAccount(id) {
      click("Seleziona conto", dialog());
      await waitFor(() => document.querySelector(".assistant-accounts"));
      const radio = find(`input[name="assistant-account"][value="${id}"]`, dialog());
      radio.click();
      return find("form", dialog());
    }
  };
}

for (const account of [checking, cash]) {
  for (const delta of [311, -207]) {
    const income = delta > 0;
    test(`modifica singola ${account.type} ${income ? "positiva" : "negativa"} e salva un solo movimento con data scelta`, async (t) => {
      const ui = await setup(t);
      const form = ui.beginPosition(account.name);
      const value = account.currentValueCents + delta;
      ui.fill("value", (value / 100).toFixed(2).replace(".", ","), form);
      ui.submit(form);
      ui.submit(form);
      await waitFor(() => !form.isConnected);
      assert.match(ui.dialog().textContent, new RegExp(account.name));
      assert.match(ui.dialog().textContent, /Saldo precedente.*Nuovo saldo.*Variazione/);
      assert.match(ui.dialog().textContent, income ? /3,11/ : /2,07/);
      const saved = await ui.db.exportData();
      assert.equal(saved.positions.find(({ id }) => id === account.id).currentValueCents, value);
      assert.deepEqual(saved.movements, []);
      const revision = (await ui.db.getWebhookBackupState()).revision;
      ui.click(income ? "Registra entrata" : "Registra uscita", ui.dialog());
      const quick = ui.find("form", ui.dialog());
      assert.equal(quick.querySelector('[name="kind"], [name="amount"]'), null);
      assert.equal(ui.field("date", quick).value, todayCivilDate());
      ui.fill("date", priorDate, quick);
      ui.fill("description", "Movimento sintetico", quick);
      if (!income) ui.fill("expenseType", "extraordinary", quick);
      const categoryId = income ? "income-refund" : "expense-extra-car";
      ui.fill("category", categoryId, quick);
      ui.submit(quick);
      ui.submit(quick);
      await waitFor(() => !quick.isConnected);
      ui.noProposal();
      const final = await ui.db.exportData();
      assert.equal(final.movements.length, 1);
      const [{ id, createdAt, updatedAt, ...movement }] = final.movements;
      assert.deepEqual(movement, {
        kind: income ? "income" : "expense",
        amountCents: Math.abs(delta),
        date: priorDate,
        description: "Movimento sintetico",
        categoryId,
        ...(income ? {} : { expenseType: "extraordinary" })
      });
      assert.deepEqual({ ...final, movements: [] }, saved);
      assert.equal((await ui.db.getWebhookBackupState()).revision, revision + 1);
    });
  }
}

test("rifiuto, Escape, annullamento e categoria archiviata lasciano il saldo già aggiornato", async (t) => {
  const ui = await setup(t);
  for (const [value, dismiss] of [
    ["21", () => ui.click("No, grazie", ui.dialog())],
    ["22", ui.closeByEscape],
    ["23", () => { ui.click("Registra entrata", ui.dialog()); ui.click("Annulla", ui.dialog()); }]
  ]) {
    const form = ui.beginPosition(checking.name);
    ui.fill("value", value, form);
    await ui.finish(form);
    const before = await ui.db.readWebhookBackupSnapshot();
    dismiss();
    ui.noProposal();
    assert.deepEqual(await ui.db.readWebhookBackupSnapshot(), before);
  }

  const form = ui.beginPosition(checking.name);
  ui.fill("value", "24", form);
  await ui.finish(form);
  ui.click("Registra entrata", ui.dialog());
  const quick = ui.find("form", ui.dialog());
  const chosen = await ui.db.get(STORE.categories, "income-other");
  ui.fill("category", chosen.id, quick);
  await ui.db.put(STORE.categories, { ...chosen, archived: true });
  const before = await ui.db.readWebhookBackupSnapshot();
  ui.submit(quick);
  await waitFor(() => quick.querySelector(".form-error").textContent.includes("categoria attiva"));
  assert.deepEqual(await ui.db.readWebhookBackupSnapshot(), before);
  ui.click("Chiudi", ui.dialog());
  ui.noProposal();
});

test("l’errore di scrittura del movimento aggiuntivo consente il tentativo successivo", async (t) => {
  const ui = await setup(t);
  const form = ui.beginPosition(checking.name);
  ui.fill("value", "22", form);
  await ui.finish(form);
  ui.click("Registra entrata", ui.dialog());
  const quick = ui.find("form", ui.dialog());
  const save = ui.db.addAssistedMovement.bind(ui.db);
  const before = await ui.db.readWebhookBackupSnapshot();
  ui.db.addAssistedMovement = async () => { throw new Error("Scrittura locale non riuscita."); };
  ui.submit(quick);
  await waitFor(() => quick.querySelector(".form-error").textContent.includes("Scrittura locale"));
  assert.deepEqual(await ui.db.readWebhookBackupSnapshot(), before);
  ui.db.addAssistedMovement = save;
  await ui.finish(quick);
  ui.noProposal();
  assert.equal((await ui.db.getAll(STORE.movements)).length, 1);
});

test("una proposta attende il commit originale e non appare se il salvataggio fallisce", async (t) => {
  const ui = await setup(t);
  const positionForm = ui.beginPosition(checking.name);
  ui.fill("value", "25", positionForm);
  const save = ui.db.saveCurrentPosition.bind(ui.db);
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  ui.db.saveCurrentPosition = async (...args) => { await pending; return save(...args); };
  ui.submit(positionForm);
  assert.equal((await ui.db.get(STORE.positions, checking.id)).currentValueCents, 2_000);
  ui.noProposal();
  release();
  await waitFor(() => !positionForm.isConnected);
  ui.click("No, grazie", ui.dialog());
  const movementForm = ui.beginMovement();
  const put = ui.db.put.bind(ui.db);
  ui.db.put = async () => { throw new Error("Scrittura rifiutata"); };
  ui.submit(movementForm);
  await waitFor(() => movementForm.querySelector(".form-error").textContent === "Scrittura rifiutata");
  ui.noProposal();
  assert.deepEqual(await ui.db.getAll(STORE.movements), []);
  ui.db.put = put;
  await ui.finish(movementForm);
  assert.match(ui.dialog().textContent, /Aggiorna anche il saldo/);
});

test("il modulo rapido gestisce l’assenza di categorie attive", async (t) => {
  const ui = await setup(t, { prepare: async (db) => {
    const categories = await db.getAllByIndex(STORE.categories, "by-kind", "income");
    for (const category of categories) await db.put(STORE.categories, { ...category, archived: true });
  } });
  const positionForm = ui.beginPosition(checking.name);
  ui.fill("value", "21", positionForm);
  await ui.finish(positionForm);
  ui.click("Registra entrata", ui.dialog());
  assert.equal(ui.button("Salva movimento", ui.dialog()).disabled, true);
  assert.match(ui.dialog().textContent, /Nessuna categoria attiva/);
  ui.click("Annulla", ui.dialog());
  ui.noProposal();
  assert.deepEqual(await ui.db.getAll(STORE.movements), []);
  assert.equal((await ui.db.get(STORE.positions, checking.id)).currentValueCents, 2_100);
});

test("nuova uscita: solo conti compatibili, anteprima negativa, un solo salvataggio e successive modifiche indipendenti", async (t) => {
  const ui = await setup(t, { positions: [
    checking, cash, deposit, { ...deposit, id: "free", depositType: "free" },
    { ...cash, id: "archived", status: "archived" },
    { ...deposit, id: "etf", type: "etf" }, { ...deposit, id: "bond", type: "bond" }, { ...deposit, id: "other", type: "other" }
  ] });
  const original = ui.beginMovement();
  ui.submit(original);
  ui.submit(original);
  await waitFor(() => !original.isConnected);
  assert.match(ui.dialog().textContent, /uscita.*30,00/);
  const balanceForm = await ui.selectAccount(checking.id);
  const choices = [...balanceForm.querySelectorAll('input[type="radio"]')].map(({ value }) => value);
  assert.deepEqual(choices, [checking.id, cash.id]);
  assert.match(balanceForm.textContent, /Conto corrente.*Contanti sintetici.*Saldo attuale.*20,00.*Uscita.*30,00.*Nuovo saldo.*10,00/);
  assert.match(balanceForm.textContent, /nuovo saldo sarà negativo/);
  assert.equal((await ui.db.get(STORE.positions, checking.id)).currentValueCents, 2_000);
  ui.submit(balanceForm);
  ui.submit(balanceForm);
  await waitFor(() => !balanceForm.isConnected);
  ui.noProposal();
  const after = await ui.db.exportData();
  assert.equal(after.positions.find(({ id }) => id === checking.id).currentValueCents, -1_000);
  assert.equal(after.movements.length, 1);
  assert.equal("positionId" in after.movements[0], false);
  assert.equal("accountLink" in after.movements[0], false);

  ui.click("Modifica movimento Supermercato");
  const edit = ui.find(".edit-sheet[open] form");
  ui.fill("amount", "40", edit);
  await ui.finish(edit);
  ui.noProposal();
  ui.click("Altre azioni per Supermercato");
  ui.click("Elimina", ui.find(".action-sheet[open]"));
  await waitFor(() => !document.querySelector(".registered-movement-row"));
  ui.noProposal();
  assert.deepEqual(await ui.db.exportData(), { ...after, movements: [] });
});

test("anteprima aggiornata e riconferma, conto scomparso ed errore patrimoniale mantengono il movimento", async (t) => {
  const ui = await setup(t);
  const original = ui.beginMovement({ kind: "income", amount: "5", date: priorDate });
  await ui.finish(original);
  assert.match(ui.dialog().textContent, /entrata.*5,00/);
  const form = await ui.selectAccount(cash.id);
  await ui.db.put(STORE.positions, { ...cash, currentValueCents: 8_000 });
  ui.submit(form);
  await waitFor(() => form.textContent.includes("conferma di nuovo"));
  assert.match(form.textContent, /Saldo attuale.*80,00.*Nuovo saldo.*85,00/);
  assert.equal((await ui.db.get(STORE.positions, cash.id)).currentValueCents, 8_000);

  await ui.db.delete(STORE.positions, cash.id);
  ui.submit(form);
  await waitFor(() => form.textContent.includes("non è più disponibile"));
  assert.equal(form.querySelector('[value="cash"]'), null);
  const apply = ui.db.applyMovementToBalance.bind(ui.db);
  ui.db.applyMovementToBalance = async () => { throw new Error("Errore sintetico"); };
  ui.find('[value="bank"]', form).click();
  const before = await ui.db.readWebhookBackupSnapshot();
  ui.submit(form);
  await waitFor(() => form.textContent.includes("Il movimento resta registrato"));
  assert.deepEqual(await ui.db.readWebhookBackupSnapshot(), before);
  ui.db.applyMovementToBalance = apply;
  await ui.finish(form);
  ui.noProposal();
  assert.equal((await ui.db.get(STORE.positions, checking.id)).currentValueCents, 2_500);
  assert.equal((await ui.db.getAll(STORE.movements))[0].date, priorDate);
  assert.deepEqual((await ui.db.getAll(STORE.snapshots)).map(({ effectiveDate }) => effectiveDate), [todayCivilDate()]);
});

test("rifiuto e annullamento dell’aggiornamento saldo lasciano solo il movimento originale", async (t) => {
  const ui = await setup(t);
  for (const step of ["rifiuto", "chiusura", "annulla"]) {
    const form = ui.beginMovement();
    await ui.finish(form);
    const before = await ui.db.readWebhookBackupSnapshot();
    if (step === "rifiuto") ui.click("No, grazie", ui.dialog());
    if (step === "chiusura") ui.click("Chiudi", ui.dialog());
    if (step === "annulla") {
      const update = await ui.selectAccount(cash.id);
      ui.click("Annulla", update);
    }
    ui.noProposal();
    assert.deepEqual(await ui.db.readWebhookBackupSnapshot(), before);
  }
  assert.equal((await ui.db.getAll(STORE.movements)).length, 3);
  assert.deepEqual(await ui.db.getAll(STORE.snapshots), []);
});

test("nessuna proposta quando i conti compatibili mancano o scompaiono prima della selezione", async (t) => {
  const ui = await setup(t, { positions: [deposit, { ...cash, status: "archived" }] });
  await ui.finish(ui.beginMovement());
  ui.noProposal();
  await ui.db.put(STORE.positions, checking);
  await ui.finish(ui.beginMovement());
  await ui.db.delete(STORE.positions, checking.id);
  ui.click("Seleziona conto", ui.dialog());
  await waitFor(() => ui.dialog().textContent.includes("Nessun conto compatibile"));
  assert.equal(ui.button("Conferma aggiornamento", ui.dialog()).disabled, true);
  ui.closeByEscape();
  assert.equal((await ui.db.getAll(STORE.movements)).length, 2);
});

test("nessuna proposta per nuovi, descrittivi, tipi esclusi, cambio tipo, archiviazione e cancellazione", async (t) => {
  const etf = { ...deposit, id: "etf", type: "etf", name: "ETF sintetico", investedCapitalCents: 500 };
  const bond = { ...etf, id: "bond", type: "bond", name: "Bond sintetico" };
  const free = { ...deposit, id: "free", depositType: "free", name: "Deposito libero sintetico" };
  const ui = await setup(t, { positions: [checking, cash, deposit, etf, bond, free] });
  ui.click("Patrimonio");
  ui.click("Aggiungi posizione");
  const add = ui.find(".modal-panel form");
  ui.fill("name", "Nuovo conto", add);
  ui.fill("value", "10", add);
  await ui.finish(add);
  ui.noProposal();

  let edit = ui.beginPosition(checking.name);
  await ui.finish(edit);
  ui.noProposal();
  edit = ui.beginPosition(checking.name);
  ui.fill("name", "Conto rinominato", edit);
  await ui.finish(edit);
  ui.noProposal();
  edit = ui.beginPosition("Conto rinominato");
  ui.fill("type", "cash", edit);
  ui.fill("value", "45", edit);
  await ui.finish(edit);
  ui.noProposal();
  for (const { name } of [deposit, etf, bond, free]) {
    edit = ui.beginPosition(name);
    ui.fill("value", "12", edit);
    await ui.finish(edit);
    ui.noProposal();
  }
  edit = ui.beginPosition("Conto rinominato");
  ui.click("Archivia posizione", edit);
  await waitFor(() => !edit.isConnected);
  ui.noProposal();
  edit = ui.beginPosition(cash.name);
  ui.click("Cancella conto", edit);
  await waitFor(() => !edit.isConnected);
  ui.noProposal();
  assert.deepEqual(await ui.db.getAll(STORE.movements), []);
});

test("l’aggiornamento massivo e la correzione o cancellazione delle fotografie escludono l’assistente", async (t) => {
  const ui = await setup(t, { positions: [checking] });
  ui.click("Patrimonio");
  ui.click("Aggiorna tutte le posizioni");
  let form = ui.find(".modal-panel form");
  ui.fill("value-bank", "35", form);
  await ui.finish(form);
  ui.noProposal();
  await ui.db.put(STORE.positions, cash);
  ui.click("Patrimonio");
  // Il salvataggio singolo ricarica l'elenco dopo l'arrivo del secondo conto.
  form = ui.beginPosition(checking.name);
  await ui.finish(form);
  ui.click("Aggiorna tutte le posizioni");
  form = ui.find(".modal-panel form");
  ui.fill("value-bank", "22", form);
  ui.fill("value-cash", "40", form);
  await ui.finish(form);
  ui.noProposal();

  ui.click("Apri storico patrimoniale");
  ui.find('button[aria-label^="Correggi fotografia"]').click();
  const correction = ui.find(".modal-panel form");
  ui.find('input[name^="snapshot-value"]', correction).value = "61";
  await ui.finish(correction);
  ui.noProposal();
  ui.find('button[aria-label^="Elimina fotografia"]').click();
  await waitFor(() => document.querySelector(".modal-panel").textContent.includes("Nessuna fotografia"));
  ui.noProposal();
  assert.deepEqual(await ui.db.getAll(STORE.movements), []);
});

test("previsti e ricorrenze restano separati, la conversione esplicita propone il saldo dopo il commit", async (t) => {
  const ui = await setup(t, { prepare: (db) => db.put(STORE.recurringPlannedMovements, {
    ...expense, id: "modello", startsOn: todayCivilDate(), dayOfMonth: 1, active: true, createdAt: new Date().toISOString()
  }) });
  ui.noProposal();
  assert.equal((await ui.db.getAll(STORE.plannedMovements)).length, 1);
  await ui.finish(ui.beginMovement({ planned: true }));
  ui.noProposal();
  const [recurring, oneOff] = (await ui.db.getAll(STORE.plannedMovements)).sort((left, right) => Number(Boolean(right.recurringTemplateId)) - Number(Boolean(left.recurringTemplateId)));
  assert.equal(recurring.recurringTemplateId, "modello");
  assert.equal(oneOff.recurringTemplateId, undefined);
  const plannedRows = document.querySelectorAll(".planned-movement-row");
  const recurringRow = [...plannedRows].find((row) => row.textContent.includes("Ricorrente"));
  const oneOffRow = [...plannedRows].find((row) => row.textContent.includes("Una tantum"));
  ui.click("Altre azioni per Supermercato", oneOffRow);
  const sheet = ui.find(".action-sheet[open]");
  assert.deepEqual([...sheet.querySelectorAll(".action-sheet-button")].map((choice) => choice.textContent), ["Modifica", "Elimina"]);
  ui.click("Modifica", sheet);
  const edit = ui.find(".edit-sheet[open] form");
  ui.fill("amount", "40", edit);
  await ui.finish(edit);
  ui.noProposal();
  const currentOneOff = [...document.querySelectorAll(".planned-movement-row")].find((row) => row.textContent.includes("Una tantum"));
  ui.click("Altre azioni per Supermercato", currentOneOff);
  ui.click("Elimina", ui.find(".action-sheet[open]"));
  await waitFor(() => !currentOneOff.isConnected);
  ui.noProposal();
  assert.ok(!recurringRow.isConnected);
  const register = ui.button("Registra movimento previsto");
  register.click();
  register.click();
  await waitFor(() => !register.isConnected);
  assert.match(ui.dialog().textContent, /Aggiorna anche il saldo/);
  assert.equal((await ui.db.getAll(STORE.movements)).length, 1);
  assert.deepEqual(await ui.db.getAll(STORE.plannedMovements), []);
  assert.ok(await ui.db.get(STORE.recurringPlannedMovements, "modello"));
  ui.click("No, grazie", ui.dialog());
  ui.noProposal();
  assert.equal((await ui.db.get(STORE.positions, checking.id)).currentValueCents, 2_000);
  assert.equal((await ui.db.getAll(STORE.movements)).length, 1);
  ui.click("Home");
  ui.click("Apri impostazioni");
  ui.click("Gestisci movimenti previsti ricorrenti");
  const newRecurrence = ui.find(".modal-panel form");
  ui.fill("recurring-kind", "income", newRecurrence);
  ui.fill("recurring-category", "income-salary", newRecurrence);
  ui.fill("recurring-day", "12", newRecurrence);
  ui.fill("recurring-amount", "45", newRecurrence);
  await ui.finish(newRecurrence);
  ui.noProposal();
  const salary = [...document.querySelectorAll(".modal-panel .position-row")].find((row) => row.textContent.includes("Stipendio"));
  ui.click("Modifica ricorrenza", salary);
  const editRecurrence = ui.find(".modal-panel form");
  ui.fill("recurring-amount", "52", editRecurrence);
  await ui.finish(editRecurrence);
  ui.noProposal();
  assert.equal((await ui.db.getAll(STORE.plannedMovements))[0].amountCents, 4_500);
  assert.equal((await ui.db.getAll(STORE.movements)).length, 1);
});

test("in fondo alle Impostazioni appare la versione dell’app", async (t) => {
  const ui = await setup(t, { positions: [] });
  ui.click("Apri impostazioni");
  const footer = ui.find(".preferences > :last-child");
  assert.equal(footer.textContent, `Versione ${APP_VERSION}`);
});

test("il pannello dei previsti ricorrenti torna ai tre puntini o apre il modello corretto", async (t) => {
  const ui = await setup(t, { prepare: (db) => db.put(STORE.recurringPlannedMovements, {
    ...expense, id: "modello", description: "Ricorrenza sintetica", startsOn: todayCivilDate(),
    dayOfMonth: 1, active: true, createdAt: new Date().toISOString()
  }) });
  ui.click("Movimenti");
  ui.click("Mostra movimenti previsti");
  const trigger = ui.button("Altre azioni per Ricorrenza sintetica");
  assert.equal(trigger.getAttribute("aria-haspopup"), "dialog");
  trigger.click();
  const sheet = ui.find(".action-sheet[open]");
  assert.deepEqual([...sheet.querySelectorAll(".action-sheet-button")].map((choice) => choice.textContent),
    ["Modifica", "Modifica ricorrenza", "Elimina"]);
  sheet.dispatchEvent(new window.Event("cancel", { cancelable: true }));
  assert.equal(sheet.isConnected, false);
  assert.equal(document.activeElement, trigger);
  trigger.click();
  ui.click("Modifica ricorrenza", ui.find(".action-sheet[open]"));
  assert.equal(document.querySelector(".action-sheet"), null);
  const editor = ui.field("recurring-description", ui.find(".modal-panel form"));
  assert.equal(editor.value, "Ricorrenza sintetica");
});

test("l’azione Elimina dei registrati richiede conferma e agisce solo sulla riga selezionata", async (t) => {
  const other = { ...expense, id: "altra-uscita", description: "Seconda uscita" };
  const ui = await setup(t, { prepare: async (db) => {
    await db.put(STORE.movements, expense);
    await db.put(STORE.movements, other);
  } });
  ui.click("Movimenti");
  const trigger = ui.button("Altre azioni per Seconda uscita");
  trigger.click();
  let sheet = ui.find(".action-sheet[open]");
  assert.deepEqual([...sheet.querySelectorAll(".action-sheet-button")].map((choice) => choice.textContent), ["Elimina"]);
  window.confirm = () => false;
  ui.click("Elimina", sheet);
  assert.equal(sheet.isConnected, false);
  assert.equal(document.activeElement, trigger);
  assert.ok(await ui.db.get(STORE.movements, other.id));

  window.confirm = () => true;
  trigger.click();
  sheet = ui.find(".action-sheet[open]");
  ui.click("Elimina", sheet);
  await waitFor(() => !trigger.isConnected);
  assert.equal(await ui.db.get(STORE.movements, other.id), undefined);
  assert.ok(await ui.db.get(STORE.movements, expense.id));
  ui.noProposal();
});

test("disattivazione e riattivazione persistenti senza variazioni finanziarie", async (t) => {
  const ui = await setup(t);
  const before = await ui.db.readWebhookBackupSnapshot();
  ui.click("Apri impostazioni");
  let toggle = ui.find("[role=switch]");
  assert.equal(toggle.checked, true);
  toggle.click();
  await waitFor(() => !toggle.disabled);
  assert.deepEqual(await ui.db.readWebhookBackupSnapshot(), {
    ...before, data: { ...before.data, settings: [{ key: ASSISTANT_SETTING, value: false }] }
  });
  await ui.reopen();
  ui.click("Apri impostazioni");
  toggle = ui.find("[role=switch]");
  assert.equal(toggle.checked, false);
  await ui.finish(ui.beginMovement());
  ui.noProposal();
  const accountForm = ui.beginPosition(checking.name);
  ui.fill("value", "25", accountForm);
  await ui.finish(accountForm);
  ui.noProposal();

  ui.click("Home");
  ui.click("Apri impostazioni");
  toggle = ui.find("[role=switch]");
  toggle.click();
  await waitFor(() => !toggle.disabled);
  await ui.reopen();
  await ui.finish(ui.beginMovement());
  assert.match(ui.dialog().textContent, /Aggiorna anche il saldo/);
});

test("il ripristino tramite l’interfaccia non genera proposte, una preferenza storica assente resta attiva", async (t) => {
  const ui = await setup(t);
  const legacy = await readFile(new URL("./fixtures/backups/v1.json", import.meta.url), "utf8");
  ui.click("Apri impostazioni");
  ui.click("Apri backup e ripristino");
  Object.defineProperty(ui.field("backup-file"), "files", { value: [{ text: async () => legacy }] });
  ui.click("Verifica file per ripristino");
  const restore = await waitFor(() => document.querySelector('[aria-label="Conferma ripristino completo"]'));
  restore.click();
  await waitFor(() => !restore.isConnected);
  ui.noProposal();
  assert.equal(ui.find("[role=switch]").checked, true);
  const byId = (left, right) => left.id.localeCompare(right.id);
  assert.deepEqual((await ui.db.getAll(STORE.movements)).sort(byId), JSON.parse(legacy).data.movements.sort(byId));
});

test("modifica in un solo pannello, conferma dello scarto e ritorno al controllo di origine", async (t) => {
  const ui = await setup(t, { prepare: (db) => db.put(STORE.movements, expense) });
  const before = await ui.db.exportData();
  const form = ui.beginPosition(checking.name);
  assert.equal(document.querySelectorAll(".modal-overlay").length, 1);
  assert.equal(document.querySelector(".holding-group form"), null);
  const sheet = ui.find("dialog.edit-sheet[open]");
  assert.equal(ui.find(".edit-fields input", sheet).name, "value");
  assert.equal(ui.find(".form-actions", sheet).closest(".edit-fields"), null);
  ui.fill("value", "400,17", form);
  let prompts = 0;
  window.confirm = () => ++prompts === 3;
  sheet.dispatchEvent(new window.Event("cancel", { cancelable: true }));
  ui.click("Chiudi", sheet);
  assert.equal(ui.field("value", sheet).value, "400,17");
  ui.click("Annulla", sheet);
  assert.equal(prompts, 3);
  assert.equal(sheet.isConnected, false);
  assert.equal(document.activeElement, ui.button("Dettagli Conto sintetico"));

  ui.click("Movimenti");
  ui.click("Modifica movimento Supermercato");
  assert.equal(document.querySelector(".movement-ledger form"), null);
  const editor = ui.find(".edit-sheet[open]");
  assert.equal(ui.find(".edit-fields input", editor).name, "amount");
  ui.fill("amount", "40", editor);
  ui.fill("amount", "30,00", editor);
  editor.click();
  assert.equal(prompts, 3);
  assert.equal(editor.isConnected, false);
  assert.equal(document.activeElement, ui.button("Modifica movimento Supermercato"));
  assert.deepEqual(await ui.db.exportData(), before);
});

test("l'ingranaggio apre le Impostazioni dalle quattro sezioni e ritorna al punto di partenza", async (t) => {
  const ui = await setup(t);
  window.scrollTo = (_, y) => { window.scrollY = y; };
  for (const section of ["Home", "Patrimonio", "Movimenti", "Analisi"]) {
    ui.click(section);
    window.scrollY = 350;
    ui.click("Apri impostazioni");
    assert.equal(window.scrollY, 0);
    ui.click(section === "Home" ? "Torna alla Home" : `Torna a ${section}`);
    assert.equal(window.scrollY, 350);
    assert.equal(ui.button(section).getAttribute("aria-current"), "page");
    assert.equal(document.activeElement, ui.button("Apri impostazioni"));
  }
});
