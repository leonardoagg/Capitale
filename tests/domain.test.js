import test from "node:test";
import assert from "node:assert/strict";
import { formatEuro, formatEuroInput, parseEuroToCents, sumCents } from "../js/domain/money.js";
import { defaultCivilDateForMonth, isCivilDate, todayCivilDate } from "../js/domain/date.js";
import { assertMovement, assertPosition } from "../js/domain/validation.js";

test("gestisce importi italiani in centesimi interi", () => {
  assert.equal(parseEuroToCents("1.234,56"), 123456);
  assert.equal(parseEuroToCents("0,1"), 10);
  assert.equal(parseEuroToCents("-10,00"), null);
  assert.equal(parseEuroToCents("-10,00", { allowNegative: true }), -1000);
  assert.equal(parseEuroToCents("12,345"), null);
  assert.equal(sumCents([650000, 1500000, 30000, 1300000, 800000]), 4280000);
  assert.equal(formatEuro(150000), "1.500,00 €");
});

test("mostra e ripristina i centesimi esatti fino al limite degli interi sicuri", () => {
  const maximum = Number.MAX_SAFE_INTEGER;
  assert.equal(formatEuro(maximum), "90.071.992.547.409,91 €");
  assert.equal(formatEuro(-maximum), "-90.071.992.547.409,91 €");
  assert.equal(formatEuro(-1), "-0,01 €");
  assert.equal(formatEuro(1, { signDisplay: "exceptZero" }), "+0,01 €");
  assert.equal(parseEuroToCents(formatEuroInput(-maximum), { allowNegative: true }), -maximum);
});

test("mantiene date civili senza slittamenti UTC", () => {
  assert.equal(isCivilDate("2024-02-29"), true);
  assert.equal(isCivilDate("2025-02-29"), false);
  assert.equal(todayCivilDate(new Date("2026-11-27T23:30:00+01:00")), "2026-11-27");
});

test("precompila il giorno corretto nel mese selezionato", () => {
  const now = new Date("2026-03-31T12:00:00.000Z");
  assert.equal(defaultCivilDateForMonth("2026-03", now), "2026-03-31");
  assert.equal(defaultCivilDateForMonth("2026-02", now), "2026-02-28");
  assert.equal(defaultCivilDateForMonth("2028-02", now), "2028-02-29");
  assert.throws(() => defaultCivilDateForMonth("2026-13", now), /Mese non valido/);
});

test("rifiuta movimenti e posizioni non validi", () => {
  assert.throws(() => assertMovement({ kind: "expense", amountCents: 0, date: "2026-01-01", categoryId: "x", expenseType: "fixed" }));
  assert.throws(() => assertMovement({ kind: "income", amountCents: 100, date: "2026-01-01", categoryId: "x", expenseType: "fixed" }));
  assert.throws(() => assertPosition({ type: "etf", name: "ETF", currentValueCents: 100, investedCapitalCents: -1 }));
});

test("accetta i campi informativi di una obbligazione e rifiuta una scadenza non valida", () => {
  assert.doesNotThrow(() => assertPosition({ type: "bond", name: "Obbligazione sintetica", status: "active", currentValueCents: 1000, investedCapitalCents: 900, institution: "Broker", isin: "IT0000000000", coupon: "3,00%", maturityDate: "2030-12-31" }));
  assert.throws(() => assertPosition({ type: "deposit", name: "Deposito", status: "active", currentValueCents: 1000, maturityDate: "2030-02-30" }), /Scadenza/);
});

test("rifiuta importi e date dei movimenti non validi", () => {
  assert.throws(() => assertMovement({ kind: "expense", amountCents: -1, date: "2026-11-01", categoryId: "expense-variable-other", expenseType: "variable" }));
  assert.throws(() => assertMovement({ kind: "income", amountCents: 100, date: "2026-02-30", categoryId: "income-other" }));
});
