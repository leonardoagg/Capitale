import test from "node:test";
import assert from "node:assert/strict";
import { calculateMonthlyBalancePeriod, calculateMonthlyHistory, monthlyBalanceYears, calculateMonthlyProjection, calculateMonthlySummary, calculatePlannedMonthlySummary, plannedInstanceFromTemplate, recurringDateForMonth } from "../js/domain/movements.js";
import { movementListDetails, plannedWealthVariation } from "../js/ui/shell.js";

test("calcola il bilancio mensile registrato senza toccare il patrimonio", () => {
  const summary = calculateMonthlySummary([
    { kind: "income", amountCents: 210000, date: "2026-11-01" },
    { kind: "expense", expenseType: "fixed", amountCents: 63000, date: "2026-11-02" },
    { kind: "expense", expenseType: "variable", amountCents: 17000, date: "2026-11-03" },
    { kind: "expense", expenseType: "extraordinary", amountCents: 15000, date: "2026-11-04" },
    { kind: "income", amountCents: 100, date: "2026-10-31" }
  ], "2026-11");
  assert.equal(summary.incomeCents, 210000);
  assert.equal(summary.expenseCents, 95000);
  assert.equal(summary.balanceCents, 115000);
  assert.deepEqual(summary.byExpenseType, { fixed: 63000, variable: 17000, extraordinary: 15000 });
});

test("un mese senza movimenti restituisce zeri, non NaN", () => {
  assert.deepEqual(calculateMonthlySummary([], "2026-11"), { incomeCents: 0, expenseCents: 0, balanceCents: 0, byExpenseType: { fixed: 0, variable: 0, extraordinary: 0 }, movements: [] });
});

test("raggruppa entrate e uscite per mese senza coinvolgere il patrimonio", () => {
  const history = calculateMonthlyHistory([
    { kind: "expense", amountCents: 200, date: "2026-10-31" },
    { kind: "income", amountCents: 1000, date: "2026-11-01" },
    { kind: "expense", amountCents: 300, date: "2026-11-15" }
  ]);
  assert.deepEqual(history, [{ month: "2026-10", incomeCents: 0, expenseCents: 200, balanceCents: -200 }, { month: "2026-11", incomeCents: 1000, expenseCents: 300, balanceCents: 700 }]);
});

test("rispetta i confini tra dicembre e gennaio e ricalcola dopo una modifica data", () => {
  const movements = [
    { id: "new-year", kind: "expense", expenseType: "variable", amountCents: 2500, date: "2026-12-31" },
    { id: "january", kind: "income", amountCents: 10000, date: "2027-01-01" }
  ];
  assert.equal(calculateMonthlySummary(movements, "2026-12").expenseCents, 2500);
  assert.equal(calculateMonthlySummary(movements, "2027-01").incomeCents, 10000);
  const moved = movements.map((movement) => movement.id === "new-year" ? { ...movement, date: "2027-01-01", amountCents: 3000 } : movement);
  assert.equal(calculateMonthlySummary(moved, "2026-12").expenseCents, 0);
  assert.equal(calculateMonthlySummary(moved, "2027-01").expenseCents, 3000);
});

test("calcola i previsti senza mescolarli ai movimenti registrati", () => {
  const summary = calculatePlannedMonthlySummary([
    { kind: "income", amountCents: 200000, date: "2026-02-01" },
    { kind: "expense", amountCents: 75000, date: "2026-02-28" },
    { kind: "expense", amountCents: 1, date: "2026-03-01" }
  ], "2026-02");
  assert.deepEqual(summary, { incomeCents: 200000, expenseCents: 75000, netCents: 125000, movements: [{ kind: "income", amountCents: 200000, date: "2026-02-01" }, { kind: "expense", amountCents: 75000, date: "2026-02-28" }] });
});

test("calcola il bilancio previsto come registrato più netto previsto, nello stesso mese", () => {
  const movements = [{ kind: "income", amountCents: 200000, date: "2026-02-01" }, { kind: "expense", amountCents: 60000, date: "2026-02-02" }, { kind: "expense", amountCents: 1, date: "2026-03-01" }];
  const planned = [{ kind: "income", amountCents: 30000, date: "2026-02-15" }, { kind: "expense", amountCents: 45000, date: "2026-02-28" }, { kind: "expense", amountCents: 1, date: "2026-01-31" }];
  assert.deepEqual(calculateMonthlyProjection(movements, planned, "2026-02"), { registeredBalanceCents: 140000, plannedNetCents: -15000, projectedBalanceCents: 125000 });
});

test("adatta i giorni ricorrenti alla fine del mese senza slittare", () => {
  assert.equal(recurringDateForMonth("2026-02", 31), "2026-02-28");
  assert.equal(recurringDateForMonth("2028-02", 29), "2028-02-29");
  assert.equal(recurringDateForMonth("2026-04", 31), "2026-04-30");
  const instance = plannedInstanceFromTemplate({ id: "rent", kind: "expense", amountCents: 90000, categoryId: "expense-fixed-rent", expenseType: "fixed", dayOfMonth: 31 }, "2026-02", { id: "rent-feb", now: "2026-02-01T10:00:00.000Z" });
  assert.equal(instance.date, "2026-02-28");
  assert.equal(instance.occurrenceKey, "rent:2026-02");
});

test("mostra la descrizione come titolo del movimento e usa la categoria come fallback", () => {
  assert.deepEqual(
    movementListDetails({ kind: "expense", expenseType: "variable", description: " Spesa settimanale Esselunga " }, "Supermercato"),
    { title: "Spesa settimanale Esselunga", category: "Supermercato", typeLabel: "Variabile", showCategory: true }
  );
  assert.deepEqual(
    movementListDetails({ kind: "income" }, "Stipendio"),
    { title: "Stipendio", category: "Stipendio", typeLabel: "Entrata", showCategory: false }
  );
});

test("espone lo scostamento del patrimonio previsto rispetto a quello attuale", () => {
  assert.deepEqual(plannedWealthVariation(252831), { absoluteCents: 252831, sign: "+", tone: "positive" });
  assert.deepEqual(plannedWealthVariation(-12600), { absoluteCents: 12600, sign: "−", tone: "negative" });
  assert.deepEqual(plannedWealthVariation(0), { absoluteCents: 0, sign: "", tone: "neutral" });
});

const balanceHistory = calculateMonthlyHistory([
  { kind: "income", amountCents: 4000, date: "2023-12-01" },
  { kind: "income", amountCents: 10000, date: "2024-12-31" },
  { kind: "expense", amountCents: 2500, date: "2025-01-01" },
  { kind: "income", amountCents: 1250, date: "2025-03-03" },
  { kind: "expense", amountCents: 1250, date: "2025-03-04" },
  { kind: "income", amountCents: 2000, date: "2026-03-01" },
  { kind: "income", amountCents: 99999, date: "2026-04-01" },
  { kind: "income", amountCents: 99999, date: "2027-01-01" }
]);

test("elenca tutti gli anni dallo storico al corrente, anche quelli senza movimenti", () => {
  assert.deepEqual(monthlyBalanceYears(balanceHistory, "2026-03"), ["2026", "2025", "2024", "2023"]);
  assert.deepEqual(monthlyBalanceYears(balanceHistory, "2022-01"), ["2022"]);
  assert.deepEqual(monthlyBalanceYears([], "2026-03"), ["2026"]);
  assert.deepEqual(monthlyBalanceYears([balanceHistory[0], balanceHistory.at(-1)], "2026-03"), ["2026", "2025", "2024", "2023"]);
});

test("distingue bilanci positivi, negativi, nulli e mesi vuoti in un singolo anno", () => {
  const prior = calculateMonthlyBalancePeriod(balanceHistory, "2025", "2026-03");
  assert.deepEqual(prior.months.slice(0, 3), [
    { month: "2025-01", balanceCents: -2500 },
    { month: "2025-02", balanceCents: null },
    { month: "2025-03", balanceCents: 0 }
  ]);
  assert.equal(prior.months.length, 12);
  assert.equal(prior.totalCents, -2500);
  assert.equal(prior.averageCents, -208);

  const current = calculateMonthlyBalancePeriod(balanceHistory, "2026", "2026-03");
  assert.deepEqual(current.months.map(({ balanceCents }) => balanceCents), [null, null, 2000]);
  assert.equal(current.totalCents, 2000);
  assert.equal(current.averageCents, 667);
});

test("gli intervalli mobili coprono 12, 24 e 36 mesi e calcolano la media dai mesi coperti", () => {
  for (const [mode, first, length, total, average] of [
    ["last1", "2025-04", 12, 2000, 167],
    ["last2", "2024-04", 24, 9500, 396],
    ["last3", "2023-04", 36, 13500, 482],
    ["all", "2023-12", 28, 13500, 482]
  ]) {
    const result = calculateMonthlyBalancePeriod(balanceHistory, mode, "2026-03");
    assert.equal(result.months[0].month, first);
    assert.equal(result.months.at(-1).month, "2026-03");
    assert.equal(result.months.length, length);
    assert.equal(result.totalCents, total);
    assert.equal(result.averageCents, average);
  }
  const { months } = calculateMonthlyBalancePeriod(balanceHistory, "last2", "2026-03");
  const december = months.findIndex(({ month }) => month === "2024-12");
  assert.deepEqual(months.slice(december, december + 2), [
    { month: "2024-12", balanceCents: 10000 },
    { month: "2025-01", balanceCents: -2500 }
  ]);
  const partial = calculateMonthlyBalancePeriod(balanceHistory.slice(1), "last3", "2026-03");
  assert.equal(partial.averageCents, 594); // Dicembre 2024–marzo 2026: 16 mesi.
});

test("le finestre terminano sempre nel mese corrente anche a cavallo degli anni", () => {
  for (const [mode, decemberStart, aprilStart] of [
    ["last1", "2026-01", "2026-05"],
    ["last2", "2025-01", "2025-05"],
    ["last3", "2024-01", "2024-05"]
  ]) {
    for (const [current, first] of [["2026-12", decemberStart], ["2027-04", aprilStart]]) {
      const { months } = calculateMonthlyBalancePeriod(balanceHistory, mode, current);
      assert.equal(months[0].month, first);
      assert.equal(months.at(-1).month, current);
    }
  }
});

test("gestisce storico assente, mesi prima dello storico e periodi senza registrazioni", () => {
  const empty = { months: [], incomeCents: 0, expenseCents: 0, totalCents: 0, averageCents: null };
  assert.deepEqual(calculateMonthlyBalancePeriod([], "2026", "2026-03"), empty);
  assert.deepEqual(calculateMonthlyBalancePeriod(balanceHistory, "all", "2023-11"), empty);
  const recent = balanceHistory.slice(5);
  const beforeFirst = calculateMonthlyBalancePeriod(recent, "last2", "2025-12");
  assert.equal(beforeFirst.averageCents, null);
  const afterLast = calculateMonthlyBalancePeriod(recent.slice(0, 1), "2027", "2027-02");
  assert.equal(afterLast.totalCents, 0);
  assert.equal(afterLast.averageCents, 0);
});
