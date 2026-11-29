import { STORE } from "../db/schema.js";
import { isCivilDate } from "../domain/date.js";
import { assertMovement, assertPosition, isSafeCents } from "../domain/validation.js";

export const BACKUP_FORMAT_VERSION = 1;
const EXPORTED_STORES = [STORE.positions, STORE.snapshots, STORE.snapshotItems, STORE.movements, STORE.categories, STORE.settings];

export async function createBackup(database, now = new Date()) {
  return { format: "capitale-backup", formatVersion: BACKUP_FORMAT_VERSION, createdAt: now.toISOString(), data: await database.exportData() };
}

export function validateBackup(backup) {
  if (!backup || backup.format !== "capitale-backup" || backup.formatVersion !== BACKUP_FORMAT_VERSION || !isIso(backup.createdAt) || !backup.data || typeof backup.data !== "object") throw new TypeError("Il file non è un backup Capitale supportato.");
  for (const store of EXPORTED_STORES) {
    if (!Array.isArray(backup.data[store])) throw new TypeError(`Archivio backup non valido: ${store}.`);
    const ids = new Set();
    for (const record of backup.data[store]) { if (!record || typeof record.id !== "string" && typeof record.key !== "string") throw new TypeError(`Record non valido in ${store}.`); const id = record.id ?? record.key; if (ids.has(id)) throw new TypeError(`Identificatore duplicato in ${store}.`); ids.add(id); }
  }
  validateRecords(backup.data);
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
  for (const category of data[STORE.categories]) if (!["income", "expense"].includes(category.kind) || typeof category.name !== "string" || !category.name.trim() || typeof category.archived !== "boolean") throw new TypeError("Categoria backup non valida.");
  for (const setting of data[STORE.settings]) if (typeof setting.key !== "string" || !setting.key) throw new TypeError("Impostazione backup non valida.");
}
