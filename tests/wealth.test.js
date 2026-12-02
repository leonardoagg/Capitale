import test from "node:test";
import assert from "node:assert/strict";
import { calculateInvestmentAnalysis, calculateInvestmentGain, calculateInvestmentHistory, calculateInvestmentPerformance, calculateWealthAllocation, calculateWealthHistory, calculateWealthSummary, calculateWealthVariation, filterWealthHistory } from "../js/domain/wealth.js";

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

test("filtra gli investimenti con gli stessi periodi patrimoniali e preserva gli indicatori correnti", () => {
  const dates = ["2023-08-30", "2023-08-31", "2024-02-29", "2024-03-02", "2024-05-30", "2024-05-31", "2024-07-30", "2024-07-31", "2024-08-31"];
  const snapshots = dates.map((effectiveDate) => ({ id: effectiveDate, effectiveDate }));
  const items = dates.map((snapshotId, index) => ({ snapshotId, type: "etf", valueCents: 1000 + index * 100, investedCapitalCents: 1200 }));
  const baseline = calculateInvestmentAnalysis(snapshots, items);
  assert.deepEqual(baseline.history.map(({ effectiveDate }) => effectiveDate), dates);
  assert.deepEqual(baseline.current, { valueCents: 1800, investedCapitalCents: 1200, gainCents: 600, gainPercent: 50, periodChangeCents: null, referenceDate: null });

  for (const [range, firstDate, difference] of [
    ["1m", "2024-07-31", 100],
    ["3m", "2024-05-31", 300],
    ["6m", "2024-03-02", 500],
    ["1y", "2023-08-31", 700]
  ]) {
    const filtered = calculateInvestmentAnalysis(snapshots, items, range);
    assert.deepEqual(filtered.history, filterWealthHistory(baseline.history, range));
    assert.deepEqual(filtered.current, baseline.current);
    assert.equal(filtered.period.referenceDate, firstDate);
    assert.equal(filtered.period.periodChangeCents, difference);
  }
  assert.equal(baseline.period.periodChangeCents, 800);
});

test("rispetta la soglia già usata dal patrimonio fra mesi di diversa durata", () => {
  for (const [lastDate, beforeBoundary, boundary] of [
    ["2024-03-31", "2024-03-01", "2024-03-02"],
    ["2025-03-31", "2025-03-02", "2025-03-03"],
    ["2024-02-29", "2024-01-28", "2024-01-29"]
  ]) {
    const history = [beforeBoundary, boundary, lastDate].map((effectiveDate) => ({ effectiveDate }));
    assert.deepEqual(filterWealthHistory(history, "1m"), history.slice(1));
  }
});

test("mantiene fotografie reali a zero e gestisce periodi vuoti dopo l’uscita dagli investimenti", () => {
  const snapshots = [
    { id: "holding", effectiveDate: "2026-02-01" },
    { id: "closed", effectiveDate: "2026-12-01" }
  ];
  const items = [
    { snapshotId: "holding", type: "etf", valueCents: 0, investedCapitalCents: null },
    { snapshotId: "closed", type: "checking", valueCents: 50000 }
  ];

  const empty = calculateInvestmentAnalysis([], []);
  assert.equal(empty.hasInvestmentHistory, false);
  assert.equal(empty.current, null);
  const noInvestments = calculateInvestmentAnalysis(snapshots, items.slice(1));
  assert.equal(noInvestments.hasInvestmentHistory, false);

  const shortHistory = calculateInvestmentAnalysis(snapshots.slice(0, 1), items, "1y");
  assert.deepEqual(shortHistory.history, [{ effectiveDate: "2026-02-01", valueCents: 0, investedCapitalCents: 0 }]);
  assert.equal(shortHistory.period.periodChangeCents, null);
  assert.equal(shortHistory.current.gainPercent, null);

  const recent = calculateInvestmentAnalysis(snapshots, [{ ...items[0], valueCents: 700 }, items[1]], "1m");
  assert.equal(recent.hasInvestmentHistory, true);
  assert.deepEqual(recent.history, []);
  assert.equal(recent.period, null);
  assert.equal(recent.current.valueCents, 0);
  assert.equal(recent.current.investedCapitalCents, 0);
});
