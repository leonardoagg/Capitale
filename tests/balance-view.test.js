import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { IDBFactory } from "fake-indexeddb";
import "fake-indexeddb/auto";
import { CapitaleDatabase } from "../js/db/database.js";
import { renderShell } from "../js/ui/shell.js";
import { annualBalances, calculateMonthlyBalancePeriod, calculateMonthlyHistory } from "../js/domain/movements.js";

const movements = [
  { id: "in", kind: "income", amountCents: 160010, date: "2026-03-01", categoryId: "income-other" },
  { id: "out", kind: "expense", amountCents: 125015, date: "2026-02-01", categoryId: "expense-variable-fuel", expenseType: "variable" }
];
const monthlySummaries = [
  { id: "2024-03", incomeCents: 800, expenseCents: 100 },
  { id: "2024-04", incomeCents: 100, expenseCents: 100 },
  { id: "2025-01" },
  { id: "2025-12", incomeCents: 1, expenseCents: 0 }
];

test("il raggruppamento annuale usa soltanto i mesi della finestra e distingue zero e anni vuoti", () => {
  const history = calculateMonthlyHistory(movements, monthlySummaries);
  const period = calculateMonthlyBalancePeriod(history, "last2", "2026-03");
  const rows = annualBalances(period.months);
  assert.deepEqual(rows, [
    { year: "2024", start: "2024-04", end: "2024-12", balanceCents: 0 },
    { year: "2025", start: "2025-01", end: "2025-12", balanceCents: 1 },
    { year: "2026", start: "2026-01", end: "2026-03", balanceCents: 34995 }
  ]);
  assert.equal(period.totalCents, 34996);
  const empty = annualBalances(calculateMonthlyBalancePeriod(history, "last3", "2026-03").months);
  assert.equal(empty[0].balanceCents, null);
  assert.throws(() => annualBalances([{ month: "2026-01", balanceCents: Number.MAX_SAFE_INTEGER },
    { month: "2026-02", balanceCents: 1 }]), TypeError);
});

async function setup(t, data) {
  const now = () => new Date(2026, 2, 15, 12);
  const db = await CapitaleDatabase.open({ indexedDB: new IDBFactory(), now });
  const { window } = new JSDOM("<div id='app'></div>", { pretendToBeVisual: true });
  window.scrollTo = () => {};
  Object.assign(globalThis, { document: window.document, window });
  t.after(() => {
    db.close();
    window.close();
    delete globalThis.window;
    delete globalThis.document;
  });
  await db.replaceExportedData(data);
  assert.equal(await renderShell(document.querySelector("#app"), { database: db, now }), true);
  const find = (selector) => document.querySelector(selector);
  const click = (name) => find(`button[aria-label="${name}"]`).click();
  const select = (name, value) => {
    const field = find(`select[name="${name}"]`);
    field.value = value;
    field.dispatchEvent(new window.Event("change"));
  };
  click("Analisi");
  assert.equal(find(".balance-switch"), null);
  click("Analisi movimenti");
  return { find, click, select, rows: () => [...document.querySelectorAll(".balance-table tbody tr")] };
}

test("grafico e tabella condividono periodi, importi visibili, riepiloghi e riservatezza", async (t) => {
  const { find, click, select, rows } = await setup(t, { movements, monthlySummaries,
    plannedMovements: [{ ...movements[0], id: "solo-previsto", amountCents: 100000 }] });
  const amounts = [...document.querySelectorAll(".balance-inline")];
  assert.equal(amounts.length, 12);
  assert.match(amounts.at(-2).textContent, /-1\.250,15/);
  assert.match(amounts.at(-1).textContent, /\+1\.600,10/);
  amounts.at(-1).click();
  assert.match(find(".balance-tooltip").textContent, /1\.600,10/);
  click("Tabella");
  assert.equal(rows().length, 12);
  assert.match(rows()[0].textContent, /Aprile 2025.*—/);
  assert.match(rows().at(-1).textContent, /Marzo 2026.*1\.600,10/);
  assert.equal(find(".balance-table thead td").textContent, find(".balance-summary strong").textContent);
  assert.match(find(".balance-table thead").textContent, /349,96/);
  select("balance-period", "last2");
  assert.equal(rows().length, 3);
  assert.match(rows()[0].textContent, /2024.*Apr – Dic.*0,00/);
  assert.match(rows()[2].textContent, /2026.*Gen – Mar.*349,95/);
  select("balance-period", "all");
  assert.equal(rows().length, 3);
  assert.match(find(".balance-table thead").textContent, /356,96/);
  select("balance-period", "year");
  select("balance-year", "2024");
  assert.equal(rows().length, 12);
  assert.match(find(".balance-table thead").textContent, /Totale 2024.*7,00/);
  assert.match(rows()[3].textContent, /Aprile0,00/);
  click("Apri impostazioni");
  click("Torna a Analisi");
  assert.equal(find('[name="balance-year"]').value, "2024");
  assert.equal(rows().length, 12);
  click("Nascondi importi");
  assert.doesNotMatch(find(".balance-card").outerHTML, /€|7,00|balance-table|balance-month/);
  click("Grafico");
  assert.equal(find(".balance-plot"), null);
  click("Mostra importi");
  assert.equal(find(".balance-inline").textContent, "—");
  assert.match(find(".balance-neutral").closest("button").querySelector(".balance-inline").textContent, /^0,00/);
});

test("storico di meno di dodici mesi tra due anni", async (t) => {
  const { find, click, select, rows } = await setup(t, { movements, monthlySummaries: monthlySummaries.slice(-1) });
  click("Tabella");
  select("balance-period", "all");
  assert.equal(rows().length, 4);
  assert.match(rows()[0].textContent, /Dicembre 2025/);
  select("balance-period", "year");
  assert.equal(rows().length, 3);
  assert.match(find(".balance-table thead").textContent, /Totale 2026.*349,95/);
});

test("un archivio senza registrazioni conserva lo stato vuoto in entrambe le viste", async (t) => {
  const { find, click } = await setup(t, {});
  for (const mode of ["Tabella", "Grafico"]) {
    click(mode);
    assert.match(find(".balance-content").textContent, /Nessun movimento registrato/);
    assert.equal(find(".balance-table, .balance-plot"), null);
  }
});
