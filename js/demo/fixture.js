import { defaultCategories, STORE } from "../db/schema.js";
import { monthlyWindow } from "../domain/monthly-consolidation.js";

// La demo può evolvere senza trattenere una connessione IndexedDB di una versione precedente.
// È intenzionalmente distinta sia dall'app reale sia dalle versioni demo storiche.
export const DEMO_DATABASE_NAME = "capitale-demo-v2";

const positions = [
  { id: "demo-checking", type: "checking", name: "Conto principale", institution: "Banca Demo", status: "active", currentValueCents: 684250, valuedOn: "2026-11-29", createdAt: "2026-06-01T09:00:00.000Z", updatedAt: "2026-11-29T09:00:00.000Z" },
  { id: "demo-deposit", type: "deposit", name: "Deposito vincolato", institution: "Banca Demo", status: "active", currentValueCents: 1200000, depositType: "locked", interestRate: "2,80%", maturityDate: "2027-06-30", valuedOn: "2026-11-29", createdAt: "2026-06-01T09:00:00.000Z", updatedAt: "2026-11-29T09:00:00.000Z" },
  { id: "demo-cash", type: "cash", name: "Contanti", status: "active", currentValueCents: 18500, valuedOn: "2026-11-29", createdAt: "2026-06-01T09:00:00.000Z", updatedAt: "2026-11-29T09:00:00.000Z" },
  { id: "demo-etf", type: "etf", name: "ETF azionario globale", institution: "Broker Demo", isin: "IE00B4L5Y983", status: "active", currentValueCents: 1576000, investedCapitalCents: 1380000, valuedOn: "2026-11-29", createdAt: "2026-06-01T09:00:00.000Z", updatedAt: "2026-11-29T09:00:00.000Z" },
  { id: "demo-bond", type: "bond", name: "Obbligazione governativa", institution: "Broker Demo", isin: "IT0000000001", status: "active", currentValueCents: 820000, investedCapitalCents: 800000, coupon: "3,10%", maturityDate: "2030-10-01", valuedOn: "2026-11-29", createdAt: "2026-06-01T09:00:00.000Z", updatedAt: "2026-11-29T09:00:00.000Z" }
];

const snapshots = ["2026-07-01", "2026-08-01", "2026-09-01", "2026-10-01", "2026-11-29"].map((effectiveDate, index) => ({ id: `demo-snapshot-${index + 1}`, effectiveDate, createdAt: `${effectiveDate}T09:00:00.000Z` }));
const values = [[620000, 1200000, 15000, 1400000, 805000], [635000, 1200000, 17000, 1450000, 808000], [650000, 1200000, 16500, 1490000, 812000], [670000, 1200000, 18000, 1535000, 816000], [684250, 1200000, 18500, 1576000, 820000]];
const capitals = [[1380000, 800000], [1380000, 800000], [1380000, 800000], [1380000, 800000], [1380000, 800000]];
const snapshotItems = snapshots.flatMap((snapshot, index) => positions.map((position, positionIndex) => ({ id: `demo-item-${index + 1}-${position.id}`, snapshotId: snapshot.id, positionId: position.id, type: position.type, name: position.name, valueCents: values[index][positionIndex], investedCapitalCents: position.type === "etf" ? capitals[index][0] : position.type === "bond" ? capitals[index][1] : null, depositType: position.depositType ?? null, valuedOn: snapshot.effectiveDate })));
const movements = [
  ["income-salary", "income", 260000, "2026-11-01", null, "Stipendio"], ["expense-fixed-rent", "expense", 78000, "2026-11-02", "fixed", "Affitto"], ["expense-fixed-bills", "expense", 12600, "2026-11-05", "fixed", "Utenze"], ["expense-variable-groceries", "expense", 28640, "2026-11-08", "variable", "Spesa settimanale"], ["expense-variable-food", "expense", 9400, "2026-11-12", "variable", "Cena fuori"], ["expense-variable-fuel", "expense", 7800, "2026-11-16", "variable", "Carburante"], ["expense-extra-holidays", "expense", 35000, "2026-11-20", "extraordinary", "Weekend"], ["income-interest", "income", 1540, "2026-11-25", null, "Cedola"],
  ["income-other", "income", 38500, "2024-12-19", null, "Premio"],
  ["income-other", "income", 73000, "2025-01-03", null, "Premio"],
  ["expense-extra-holidays", "expense", 47500, "2025-11-14", "extraordinary", "Weekend"],
  ["income-other", "income", 56000, "2025-12-18", null, "Premio"],
  ["expense-extra-other", "expense", 32000, "2026-01-12", "extraordinary", "Riparazione"],
  ["income-other", "income", 48500, "2026-08-03", null, "Premio"],
  ["expense-extra-holidays", "expense", 37500, "2026-09-10", "extraordinary", "Weekend"],
  ["income-refund", "income", 7800, "2026-10-04", null, "Rimborso"],
  ["expense-variable-fuel", "expense", 7800, "2026-10-02", "variable", "Carburante"]
].map(([categoryId, kind, amountCents, date, expenseType, description], index) => ({ id: `demo-movement-${index + 1}`, categoryId, kind, amountCents, date, expenseType, description, createdAt: `${date}T12:00:00.000Z`, updatedAt: `${date}T12:00:00.000Z` }));

const recurringPlannedMovements = [
  { id: "demo-recurring-salary", kind: "income", amountCents: 260000, categoryId: "income-salary", dayOfMonth: 1, startsOn: "2026-07-01", active: true, description: "Stipendio atteso", createdAt: "2026-07-01T09:00:00.000Z", updatedAt: "2026-07-01T09:00:00.000Z" },
  { id: "demo-recurring-subscription", kind: "expense", amountCents: 1299, categoryId: "expense-fixed-subscriptions", expenseType: "fixed", dayOfMonth: 5, startsOn: "2026-07-01", active: true, description: "Abbonamenti", createdAt: "2026-07-01T09:00:00.000Z", updatedAt: "2026-07-01T09:00:00.000Z" },
  { id: "demo-recurring-bill", kind: "expense", amountCents: 5870, categoryId: "expense-fixed-bills", expenseType: "fixed", dayOfMonth: 31, startsOn: "2026-07-01", active: true, description: "Bolletta stimata", createdAt: "2026-07-01T09:00:00.000Z", updatedAt: "2026-07-01T09:00:00.000Z" }
];

const plannedMovements = [
  { id: "demo-planned-salary", kind: "income", amountCents: 260000, categoryId: "income-salary", date: "2026-11-01", description: "Stipendio atteso", recurringTemplateId: "demo-recurring-salary", recurrenceMonth: "2026-11", occurrenceKey: "demo-recurring-salary:2026-11", createdAt: "2026-11-01T09:00:00.000Z", updatedAt: "2026-11-01T09:00:00.000Z" },
  { id: "demo-planned-subscription", kind: "expense", amountCents: 1299, categoryId: "expense-fixed-subscriptions", expenseType: "fixed", date: "2026-11-05", description: "Abbonamenti", recurringTemplateId: "demo-recurring-subscription", recurrenceMonth: "2026-11", occurrenceKey: "demo-recurring-subscription:2026-11", createdAt: "2026-11-01T09:00:00.000Z", updatedAt: "2026-11-01T09:00:00.000Z" },
  { id: "demo-planned-bill", kind: "expense", amountCents: 5870, categoryId: "expense-fixed-bills", expenseType: "fixed", date: "2026-11-30", description: "Bolletta stimata", recurringTemplateId: "demo-recurring-bill", recurrenceMonth: "2026-11", occurrenceKey: "demo-recurring-bill:2026-11", createdAt: "2026-11-01T09:00:00.000Z", updatedAt: "2026-11-01T09:00:00.000Z" },
  { id: "demo-planned-gift", kind: "expense", amountCents: 4500, categoryId: "expense-extra-other", expenseType: "extraordinary", date: "2026-11-29", description: "Regalo compleanno", createdAt: "2026-11-20T09:00:00.000Z", updatedAt: "2026-11-20T09:00:00.000Z" }
];

export function createDemoData() { return { [STORE.positions]: structuredClone(positions), [STORE.snapshots]: structuredClone(snapshots), [STORE.snapshotItems]: structuredClone(snapshotItems), [STORE.movements]: structuredClone(movements), [STORE.plannedMovements]: structuredClone(plannedMovements), [STORE.recurringPlannedMovements]: structuredClone(recurringPlannedMovements), [STORE.categories]: defaultCategories(), [STORE.settings]: [{ key: "demo.fixtureVersion", value: 2 }] }; }

export async function seedDemoData(database) {
  if (!(await database.getAll(STORE.positions)).length) { await database.replaceExportedData(createDemoData()); return true; }
  if ((await database.get(STORE.settings, "demo.fixtureVersion"))?.value >= 2) return false;
  const data = createDemoData();
  const { currentMonth } = monthlyWindow();
  if (!(await database.getAll(STORE.plannedMovements)).length) {
    for (const movement of data[STORE.plannedMovements].filter(({ date }) => date.slice(0, 7) >= currentMonth)) {
      await database.put(STORE.plannedMovements, movement);
    }
  }
  if (!(await database.getAll(STORE.recurringPlannedMovements)).length) for (const template of data[STORE.recurringPlannedMovements]) await database.put(STORE.recurringPlannedMovements, template);
  await database.put(STORE.settings, { key: "demo.fixtureVersion", value: 2 });
  return false;
}
