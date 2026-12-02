import test from "node:test";
import assert from "node:assert/strict";
import { wealthPlotPoints } from "../js/ui/graphics.js";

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
