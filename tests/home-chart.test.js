import test from "node:test";
import assert from "node:assert/strict";
import { timelineAxis, wealthPlotPoints } from "../js/ui/graphics.js";

test("lo storico Home conserva le distanze tra date e i valori firmati", () => {
  const history = [
    { effectiveDate: "2026-03-28", totalCents: -400 },
    { effectiveDate: "2026-03-29", totalCents: 0 },
    { effectiveDate: "2026-04-07", totalCents: 400 }
  ];
  assert.deepEqual(wealthPlotPoints(history), [{ x: 5, y: 93 }, { x: 44, y: 53 }, { x: 395, y: 13 }]);
});

test("lo storico vuoto, singolo o costante non introduce andamento", () => {
  const first = { effectiveDate: "2026-01-01", totalCents: 0 };
  assert.deepEqual(wealthPlotPoints([]), []);
  assert.deepEqual(wealthPlotPoints([first]), [{ x: 200, y: 53 }]);
  assert.deepEqual(wealthPlotPoints([first, { ...first, effectiveDate: "2026-01-02" }]), [{ x: 5, y: 53 }, { x: 395, y: 53 }]);
});

test("nelle analisi le date ravvicinate conservano le distanze e le etichette leggibili", () => {
  const ticks = timelineAxis(["2026-03-01", "2026-03-02", "2026-03-06", "2026-03-11"], 10, 110);
  assert.deepEqual(ticks.map((tick) => tick.x), [10, 20, 60, 110]);
  assert.deepEqual(ticks.map((tick) => tick.labelled), [true, false, true, true]);
  assert.deepEqual(timelineAxis(["2026-03-01"], 10, 110), [{ x: 60, labelled: true }]);
  assert.deepEqual(timelineAxis([], 10, 110), []);
});
