import { STORE } from "../db/schema.js";
import { isCivilDate } from "../domain/date.js";
import { assertMovement, assertPlannedMovement, assertPosition, assertRecurringPlannedMovement, isSafeCents } from "../domain/validation.js";

export const BACKUP_FORMAT_VERSION = 2;
const EXPORTED_STORES = [STORE.positions, STORE.snapshots, STORE.snapshotItems, STORE.movements, STORE.plannedMovements, STORE.recurringPlannedMovements, STORE.categories, STORE.settings];
const V1_EXPORTED_STORES = EXPORTED_STORES.filter((store) => ![STORE.plannedMovements, STORE.recurringPlannedMovements].includes(store));
const SUPPORTED_FORMATS = new Map([[1, V1_EXPORTED_STORES], [2, EXPORTED_STORES]]);

export async function createBackup(database, now = new Date()) {
  return { format: "capitale-backup", formatVersion: BACKUP_FORMAT_VERSION, createdAt: now.toISOString(), data: await database.exportData() };
}

export function validateBackup(backup) {
  if (!backup || backup.format !== "capitale-backup" || !SUPPORTED_FORMATS.has(backup.formatVersion) || !isIso(backup.createdAt) || !backup.data || typeof backup.data !== "object") throw new TypeError("Il file non è un backup Capitale supportato.");
  const stores = SUPPORTED_FORMATS.get(backup.formatVersion);
  for (const store of stores) {
    if (!Array.isArray(backup.data[store])) throw new TypeError(`Archivio backup non valido: ${store}.`);
    const ids = new Set();
    for (const record of backup.data[store]) { if (!record || typeof record.id !== "string" && typeof record.key !== "string") throw new TypeError(`Record non valido in ${store}.`); const id = record.id ?? record.key; if (ids.has(id)) throw new TypeError(`Identificatore duplicato in ${store}.`); ids.add(id); }
  }
  validateRecords({ ...backup.data, [STORE.plannedMovements]: backup.data[STORE.plannedMovements] ?? [], [STORE.recurringPlannedMovements]: backup.data[STORE.recurringPlannedMovements] ?? [] });
  return backup;
}

export async function restoreBackup(database, backup) { validateBackup(backup); await database.replaceExportedData(backup.data); }
function isIso(value) { return typeof value === "string" && !Number.isNaN(Date.parse(value)); }

function validateRecords(data) {
  const ids = (store) => new Set(data[store].map((record) => record.id));
  const snapshotIds = ids(STORE.snapshots); const categoryIds = ids(STORE.categories);
  for (const position of data[STORE.positions]) assertPosition(position);
  for (const snapshot of data[STORE.snapshots]) if (!isCivilDate(snapshot.effectiveDate) || !isIso(snapshot.createdAt)) throw new TypeError("Fotografia backup non valida.");
  for (const item of data[STORE.snapshotItems]) {
    if (!snapshotIds.has(item.snapshotId) || typeof item.positionId !== "string" || typeof item.name !== "string" || !isSafeCents(item.valueCents, { allowNegative: true })) throw new TypeError("Riga storica backup non valida.");
    if (item.investedCapitalCents != null && !isSafeCents(item.investedCapitalCents)) throw new TypeError("Capitale storico backup non valido.");
  }
  for (const movement of data[STORE.movements]) { assertMovement(movement); if (!categoryIds.has(movement.categoryId)) throw new TypeError("Categoria movimento assente nel backup."); }
  const templateIds = ids(STORE.recurringPlannedMovements);
  for (const template of data[STORE.recurringPlannedMovements]) assertRecurringPlannedMovement(template);
  const occurrenceKeys = new Set();
  for (const movement of data[STORE.plannedMovements]) {
    assertPlannedMovement(movement);
    if (!categoryIds.has(movement.categoryId)) throw new TypeError("Categoria movimento previsto assente nel backup.");
    if (movement.recurringTemplateId != null && !templateIds.has(movement.recurringTemplateId)) throw new TypeError("Ricorrenza movimento previsto assente nel backup.");
    if (movement.occurrenceKey != null) {
      if (occurrenceKeys.has(movement.occurrenceKey)) throw new TypeError("Occorrenza movimento previsto duplicata nel backup.");
      occurrenceKeys.add(movement.occurrenceKey);
    }
  }
  for (const category of data[STORE.categories]) if (!["income", "expense"].includes(category.kind) || typeof category.name !== "string" || !category.name.trim() || typeof category.archived !== "boolean") throw new TypeError("Categoria backup non valida.");
  for (const setting of data[STORE.settings]) if (typeof setting.key !== "string" || !setting.key) throw new TypeError("Impostazione backup non valida.");
}
