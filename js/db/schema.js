export const DB_NAME = "capitale";
// Distinto dalla versione dell'app (package.json) e dal formato dei backup.
export const DB_SCHEMA_VERSION = 3;
export const DB_VERSION = DB_SCHEMA_VERSION;

export const STORE = Object.freeze({
  positions: "positions",
  snapshots: "snapshots",
  snapshotItems: "snapshotItems",
  movements: "movements",
  monthlySummaries: "monthlySummaries",
  plannedMovements: "plannedMovements",
  recurringPlannedMovements: "recurringPlannedMovements",
  categories: "categories",
  settings: "settings",
  security: "security"
});

export const FINANCIAL_STORES = Object.freeze([
  STORE.positions, STORE.snapshots, STORE.snapshotItems, STORE.movements,
  STORE.plannedMovements, STORE.recurringPlannedMovements, STORE.monthlySummaries
]);
export const SAFETY_COPY_KEY = "retention.safetyCopy";
export const PLANNED_BEFORE_KEY = "retention.plannedBefore";
export const PROTECTED_STORES = Object.freeze([...FINANCIAL_STORES, STORE.categories]);
export const EXPORTED_STORES = Object.freeze([...PROTECTED_STORES, STORE.settings]);

const CATEGORY_DEFINITIONS = [
  ["expense-fixed-rent", "expense", "fixed", "Affitto o mutuo"],
  ["expense-fixed-subscriptions", "expense", "fixed", "Abbonamenti"],
  ["expense-fixed-insurance", "expense", "fixed", "Assicurazioni"],
  ["expense-fixed-bills", "expense", "fixed", "Bollette"],
  ["expense-fixed-phone", "expense", "fixed", "Telefonia"],
  ["expense-fixed-other", "expense", "fixed", "Altro"],
  ["expense-variable-groceries", "expense", "variable", "Supermercato"],
  ["expense-variable-food", "expense", "variable", "Ristoranti e bar"],
  ["expense-variable-fuel", "expense", "variable", "Carburante"],
  ["expense-variable-clothing", "expense", "variable", "Abbigliamento"],
  ["expense-variable-leisure", "expense", "variable", "Svago"],
  ["expense-variable-other", "expense", "variable", "Altro"],
  ["expense-extra-holidays", "expense", "extraordinary", "Vacanze"],
  ["expense-extra-electronics", "expense", "extraordinary", "Elettronica"],
  ["expense-extra-car", "expense", "extraordinary", "Automobile"],
  ["expense-extra-home", "expense", "extraordinary", "Arredamento"],
  ["expense-extra-unexpected", "expense", "extraordinary", "Imprevisti"],
  ["expense-extra-other", "expense", "extraordinary", "Altro"],
  ["income-salary", "income", null, "Stipendio"],
  ["income-refund", "income", null, "Rimborsi"],
  ["income-gift", "income", null, "Regali"],
  ["income-interest", "income", null, "Interessi e cedole"],
  ["income-other", "income", null, "Altro"]
];

export function defaultCategories() {
  return CATEGORY_DEFINITIONS.map(([id, kind, expenseType, name]) => ({ id, kind, expenseType, name, archived: false, builtIn: true }));
}

export function createSchema(database, transaction) {
  const positions = database.createObjectStore(STORE.positions, { keyPath: "id" });
  positions.createIndex("by-status", "status");
  positions.createIndex("by-type", "type");
  const snapshots = database.createObjectStore(STORE.snapshots, { keyPath: "id" });
  snapshots.createIndex("by-effective-date", "effectiveDate");
  const snapshotItems = database.createObjectStore(STORE.snapshotItems, { keyPath: "id" });
  snapshotItems.createIndex("by-snapshot", "snapshotId");
  snapshotItems.createIndex("by-position", "positionId");
  const movements = database.createObjectStore(STORE.movements, { keyPath: "id" });
  movements.createIndex("by-date", "date");
  movements.createIndex("by-category", "categoryId");
  movements.createIndex("by-kind", "kind");
  createPlannedMovementStores(database);
  const categories = database.createObjectStore(STORE.categories, { keyPath: "id" });
  categories.createIndex("by-kind", "kind");
  categories.createIndex("by-expense-type", "expenseType");
  database.createObjectStore(STORE.settings, { keyPath: "key" });
  database.createObjectStore(STORE.security, { keyPath: "key" });
  database.createObjectStore(STORE.monthlySummaries, { keyPath: "id" });
  for (const category of defaultCategories()) transaction.objectStore(STORE.categories).put(category);
}

export function upgradeSchema(database, transaction, oldVersion) {
  if (oldVersion < 2) createPlannedMovementStores(database);
  if (oldVersion < 3) {
    database.createObjectStore(STORE.monthlySummaries, { keyPath: "id" });
    let marked = false;
    for (const name of [STORE.movements, STORE.snapshots, STORE.plannedMovements]) {
      const request = transaction.objectStore(name).count();
      request.onsuccess = () => {
        if (marked || !request.result) return;
        transaction.objectStore(STORE.settings).put({ key: SAFETY_COPY_KEY, value: crypto.randomUUID() });
        marked = true;
      };
    }
  }
}

function createPlannedMovementStores(database) {
  const planned = database.createObjectStore(STORE.plannedMovements, { keyPath: "id" });
  planned.createIndex("by-date", "date");
  planned.createIndex("by-category", "categoryId");
  planned.createIndex("by-kind", "kind");
  planned.createIndex("by-recurring-template", "recurringTemplateId");
  planned.createIndex("by-occurrence", "occurrenceKey", { unique: true });
  const templates = database.createObjectStore(STORE.recurringPlannedMovements, { keyPath: "id" });
  templates.createIndex("by-active", "active");
  templates.createIndex("by-starts-on", "startsOn");
}
