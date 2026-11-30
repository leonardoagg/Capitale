import test from "node:test";
import assert from "node:assert/strict";
import { calculateMonthlyHistory, calculateMonthlySummary, calculatePlannedMonthlySummary, plannedInstanceFromTemplate, recurringDateForMonth } from "../js/domain/movements.js";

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

test("adatta i giorni ricorrenti alla fine del mese senza slittare", () => {
  assert.equal(recurringDateForMonth("2026-02", 31), "2026-02-28");
  assert.equal(recurringDateForMonth("2028-02", 29), "2028-02-29");
  assert.equal(recurringDateForMonth("2026-04", 31), "2026-04-30");
  const instance = plannedInstanceFromTemplate({ id: "rent", kind: "expense", amountCents: 90000, categoryId: "expense-fixed-rent", expenseType: "fixed", dayOfMonth: 31 }, "2026-02", { id: "rent-feb", now: "2026-02-01T10:00:00.000Z" });
  assert.equal(instance.date, "2026-02-28");
  assert.equal(instance.occurrenceKey, "rent:2026-02");
});
