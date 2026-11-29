import test from "node:test";
import assert from "node:assert/strict";
import { calculateInvestmentGain, calculateInvestmentHistory, calculateInvestmentPerformance, calculateWealthAllocation, calculateWealthHistory, calculateWealthSummary, calculateWealthVariation } from "../js/domain/wealth.js";

test("calcola patrimonio, liquidità e investimenti senza usare movimenti", () => {
  const summary = calculateWealthSummary([
    { type: "checking", status: "active", currentValueCents: 650000 },
    { type: "deposit", status: "active", depositType: "locked", currentValueCents: 1500000 },
    { type: "cash", status: "active", currentValueCents: 30000 },
    { type: "etf", status: "active", currentValueCents: 1300000, investedCapitalCents: 1200000 },
    { type: "bond", status: "active", currentValueCents: 800000, investedCapitalCents: 850000 },
    { type: "checking", status: "archived", currentValueCents: 999999 }
  ]);
  assert.equal(summary.totalCents, 4280000);
  assert.equal(summary.liquidityCents, 2180000);
  assert.equal(summary.immediatelyAvailableCents, 680000);
  assert.equal(summary.lockedDepositCents, 1500000);
  assert.equal(summary.investmentValueCents, 2100000);
  assert.equal(summary.investedCapitalCents, 2050000);
  assert.equal(summary.unrealizedGainCents, 50000);
  assert.equal(Number(summary.unrealizedGainPercent.toFixed(2)), 2.44);
});

test("non espone una percentuale quando il capitale investito è nullo", () => {
  assert.deepEqual(calculateInvestmentGain({ type: "etf", currentValueCents: 1000, investedCapitalCents: 0 }), { gainCents: 1000, percent: null });
  assert.equal(calculateInvestmentGain({ type: "cash", currentValueCents: 1000 }), null);
});

test("gestisce valori negativi senza trasformarli in una ripartizione positiva", () => {
  const summary = calculateWealthSummary([
    { type: "checking", status: "active", currentValueCents: -12500 },
    { type: "cash", status: "active", currentValueCents: 5000 },
    { type: "etf", status: "active", currentValueCents: 20000, investedCapitalCents: 0 }
  ]);
  assert.equal(summary.totalCents, 12500);
  assert.equal(summary.liquidityCents, -7500);
  assert.equal(summary.investmentValueCents, 20000);
  assert.equal(summary.unrealizedGainPercent, null);
});

test("costruisce lo storico soltanto dalle fotografie realmente disponibili", () => {
  const history = calculateWealthHistory([{ id: "second", effectiveDate: "2026-11-02", createdAt: "2026-11-02T10:00:00Z" }, { id: "first", effectiveDate: "2026-11-01", createdAt: "2026-11-01T10:00:00Z" }], [{ snapshotId: "first", valueCents: 100 }, { snapshotId: "second", valueCents: 120 }, { snapshotId: "second", valueCents: 30 }]);
  assert.deepEqual(history.map((item) => [item.effectiveDate, item.totalCents]), [["2026-11-01", 100], ["2026-11-02", 150]]);
});

test("mostra una sola fotografia, la più recente, per ciascun giorno", () => {
  const history = calculateWealthHistory([{ id: "old", effectiveDate: "2026-11-27", createdAt: "2026-11-27T08:00:00Z" }, { id: "new", effectiveDate: "2026-11-27", createdAt: "2026-11-27T12:00:00Z" }], [{ snapshotId: "old", valueCents: 100 }, { snapshotId: "new", valueCents: 200 }]);
  assert.deepEqual(history.map((item) => item.totalCents), [200]);
});

test("calcola la variazione solo tra fotografie effettive e non espone percentuali con riferimento non positivo", () => {
  assert.deepEqual(calculateWealthVariation([{ effectiveDate: "2026-11-01", totalCents: 10000 }, { effectiveDate: "2026-11-03", totalCents: 12500 }]), { referenceDate: "2026-11-01", latestDate: "2026-11-03", differenceCents: 2500, percent: 25 });
  assert.equal(calculateWealthVariation([{ effectiveDate: "2026-11-01", totalCents: 0 }, { effectiveDate: "2026-11-03", totalCents: 500 }]).percent, null);
  assert.equal(calculateWealthVariation([{ effectiveDate: "2026-11-01", totalCents: 100 }]), null);
});

test("deriva allocazione e andamento investimenti dagli importi locali effettivi", () => {
  assert.deepEqual(calculateWealthAllocation([{ type: "checking", status: "active", currentValueCents: 300 }, { type: "etf", status: "active", currentValueCents: 700 }]), [{ type: "checking", valueCents: 300, percent: 30 }, { type: "etf", valueCents: 700, percent: 70 }]);
  assert.equal(calculateWealthAllocation([{ type: "checking", status: "active", currentValueCents: -1 }]), null);
  assert.deepEqual(calculateInvestmentHistory([{ id: "first", effectiveDate: "2026-11-01", createdAt: "2026-11-01T10:00:00Z" }, { id: "second", effectiveDate: "2026-11-02", createdAt: "2026-11-02T10:00:00Z" }], [{ snapshotId: "first", type: "etf", valueCents: 100, investedCapitalCents: 80 }, { snapshotId: "second", type: "bond", valueCents: 150, investedCapitalCents: 120 }]), [{ effectiveDate: "2026-11-01", valueCents: 100, investedCapitalCents: 80 }, { effectiveDate: "2026-11-02", valueCents: 150, investedCapitalCents: 120 }]);
  assert.deepEqual(calculateInvestmentPerformance([{ effectiveDate: "2026-11-01", valueCents: 1000, investedCapitalCents: 900 }, { effectiveDate: "2026-11-02", valueCents: 1200, investedCapitalCents: 1000 }]), { valueCents: 1200, investedCapitalCents: 1000, gainCents: 200, gainPercent: 20, periodChangeCents: 200, referenceDate: "2026-11-01" });
});
