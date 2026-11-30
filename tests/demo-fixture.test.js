import test from "node:test";
import assert from "node:assert/strict";
import { createDemoData } from "../js/demo/fixture.js";
import { calculateMonthlySummary } from "../js/domain/movements.js";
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
