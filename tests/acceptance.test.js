import test from "node:test";
import assert from "node:assert/strict";
import { calculateMonthlySummary } from "../js/domain/movements.js";
import { calculateWealthSummary } from "../js/domain/wealth.js";

test("gli esempi finanziari di accettazione restano coerenti e indipendenti", () => {
  const positions = [
    { type: "checking", status: "active", currentValueCents: 650000 },
    { type: "deposit", status: "active", depositType: "locked", currentValueCents: 1500000 },
    { type: "cash", status: "active", currentValueCents: 30000 },
    { type: "etf", status: "active", currentValueCents: 1300000, investedCapitalCents: 1200000 },
    { type: "bond", status: "active", currentValueCents: 800000, investedCapitalCents: 850000 }
  ];
  const movements = [
    { kind: "income", amountCents: 210000, date: "2026-11-01" },
    { kind: "expense", expenseType: "fixed", amountCents: 63000, date: "2026-11-02" },
    { kind: "expense", expenseType: "variable", amountCents: 17000, date: "2026-11-03" },
    { kind: "expense", expenseType: "extraordinary", amountCents: 15000, date: "2026-11-04" }
  ];
  assert.deepEqual(calculateWealthSummary(positions), {
    totalCents: 4280000, liquidityCents: 2180000, immediatelyAvailableCents: 680000, lockedDepositCents: 1500000,
    investmentValueCents: 2100000, investedCapitalCents: 2050000, unrealizedGainCents: 50000, unrealizedGainPercent: 50000 / 2050000 * 100
  });
  assert.deepEqual(calculateMonthlySummary(movements, "2026-11").balanceCents, 115000);
  const afterExpense = calculateMonthlySummary([...movements, { kind: "expense", expenseType: "variable", amountCents: 5000, date: "2026-11-05" }], "2026-11");
  assert.equal(afterExpense.expenseCents, 100000);
  assert.equal(afterExpense.balanceCents, 110000);
  assert.equal(calculateWealthSummary(positions).totalCents, 4280000);
  const updatedWealth = calculateWealthSummary([{ ...positions[0], currentValueCents: 670000 }, ...positions.slice(1)]);
  assert.equal(updatedWealth.totalCents, 4300000);
  assert.equal(calculateMonthlySummary(movements, "2026-11").balanceCents, 115000);
});
