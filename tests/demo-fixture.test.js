import test from "node:test";
import assert from "node:assert/strict";
import { createDemoData } from "../js/demo/fixture.js";
import { calculateMonthlyBalancePeriod, calculateMonthlyHistory, calculateMonthlySummary } from "../js/domain/movements.js";
import { calculateWealthSummary } from "../js/domain/wealth.js";
import { STORE } from "../js/db/schema.js";

test("la fixture demo è sintetica, completa e riutilizzabile nei test", () => {
  const data = createDemoData();
  assert.equal(data[STORE.positions].length, 5);
  assert.equal(data[STORE.snapshots].length, 5);
  assert.equal(calculateWealthSummary(data[STORE.positions]).totalCents, 4298750);
  assert.equal(calculateMonthlySummary(data[STORE.movements], "2026-11").incomeCents, 261540);
  assert.equal(calculateMonthlySummary(data[STORE.movements], "2026-11").expenseCents, 171440);
  assert.equal(data[STORE.plannedMovements].length, 4);
  assert.equal(data[STORE.recurringPlannedMovements].length, 3);
});

test("la demo mostra più anni, bilanci di ogni segno e mesi senza registrazioni", () => {
  const data = createDemoData();
  const history = calculateMonthlyHistory(data[STORE.movements]);
  const { months } = calculateMonthlyBalancePeriod(history, "last3", "2026-12");
  assert.equal(history[0].month, "2024-12");
  for (const [month, balanceCents] of [["2026-08", 48500], ["2026-09", -37500], ["2026-10", 0], ["2026-12", null]]) {
    assert.equal(months.find((record) => record.month === month).balanceCents, balanceCents);
  }
  const categories = new Set(data[STORE.categories].map(({ id }) => id));
  assert.ok(data[STORE.movements].every(({ categoryId }) => categories.has(categoryId)));
});
