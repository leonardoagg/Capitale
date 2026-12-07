import { EXPORTED_STORES, PLANNED_BEFORE_KEY, SAFETY_COPY_KEY, STORE } from "../db/schema.js";
import { isCivilDate } from "../domain/date.js";
import { isMonth, monthlyWindow, planMonthlyConsolidation } from "../domain/monthly-consolidation.js";
import { assertMovement, assertPlannedMovement, assertPosition, assertRecurringPlannedMovement, isSafeCents } from "../domain/validation.js";

export const BACKUP_FORMAT_VERSION = 3;
const V2_EXPORTED_STORES = EXPORTED_STORES.filter((store) => store !== STORE.monthlySummaries);
const V1_EXPORTED_STORES = V2_EXPORTED_STORES.filter((store) => ![STORE.plannedMovements, STORE.recurringPlannedMovements].includes(store));
const SUPPORTED_FORMATS = new Map([[1, V1_EXPORTED_STORES], [2, V2_EXPORTED_STORES], [3, EXPORTED_STORES]]);

export async function createBackup(database, now = new Date()) {
  return backupEnvelope(await database.exportData(), now);
}

export async function createWebhookBackupSnapshot(database, now = new Date()) {
  const { data, webhook } = await database.readWebhookBackupSnapshot();
  return { backup: backupEnvelope(data, now), webhook };
}

export async function createConsolidationBackup(database, now = new Date()) {
  const { data, webhook } = await database.readWebhookBackupSnapshot();
  const id = data.settings.find(({ key }) => key === SAFETY_COPY_KEY)?.value;
  return { backup: backupEnvelope(data, now), safetyCopy: { id, revision: webhook.revision } };
}

function backupEnvelope(data, now) {
  const settings = data.settings.map((record) => record.key === SAFETY_COPY_KEY ? { key: record.key, value: true } : record);
  return { format: "capitale-backup", formatVersion: BACKUP_FORMAT_VERSION, createdAt: now.toISOString(), data: { ...data, settings } };
}

export function validateBackup(backup) {
  if (!backup || backup.format !== "capitale-backup" || !SUPPORTED_FORMATS.has(backup.formatVersion) || !isIso(backup.createdAt) || !backup.data || typeof backup.data !== "object") throw new TypeError("Il file non è un backup Capitale supportato.");
  const stores = backupStores(backup);
  for (const store of stores) {
    if (!Array.isArray(backup.data[store])) throw new TypeError(`Archivio backup non valido: ${store}.`);
    const ids = new Set();
    for (const record of backup.data[store]) { if (!record || typeof record.id !== "string" && typeof record.key !== "string") throw new TypeError(`Record non valido in ${store}.`); const id = record.id ?? record.key; if (ids.has(id)) throw new TypeError(`Identificatore duplicato in ${store}.`); ids.add(id); }
  }
  const data = backupData(backup);
  validateRecords(data);
  if (backup.formatVersion >= 3) validateConsolidation(data);
  return backup;
}

export async function restoreBackup(database, backup, { originalFileKept = false } = {}) {
  validateBackup(backup);
  await database.replaceExportedData(backupData(backup), { needsSafetyCopy: requiresSafetyCopy(backup), originalFileKept });
}

export function restoreNeedsSafetyCopy(backup, now = new Date()) {
  return requiresSafetyCopy(backup) && planMonthlyConsolidation(backupData(backup), monthlyWindow(now)).deletesData;
}

function requiresSafetyCopy({ data, formatVersion }) {
  if (formatVersion >= 3) return data.settings.some(({ key }) => key === SAFETY_COPY_KEY);
  return [data.movements, data.snapshots, data.plannedMovements].some((records) => records?.length);
}

function backupData(backup) {
  const stores = backupStores(backup);
  const data = Object.fromEntries(EXPORTED_STORES.map((store) => [store, stores.includes(store) ? backup.data[store] : []]));
  if (backup.formatVersion < 3) {
    data.settings = data.settings.filter(({ key }) => key !== SAFETY_COPY_KEY && key !== PLANNED_BEFORE_KEY);
  }
  return data;
}

function backupStores({ formatVersion, data }) {
  const stores = SUPPORTED_FORMATS.get(formatVersion);
  if (formatVersion !== 1) return stores;
  const optionalPlanning = [STORE.plannedMovements, STORE.recurringPlannedMovements].filter((store) => data[store] != null);
  return [...stores, ...optionalPlanning];
}

function validateConsolidation({ monthlySummaries, movements, snapshots, plannedMovements, recurringPlannedMovements, settings }) {
  const months = new Map();
  for (const summary of monthlySummaries) {
    const { id, incomeCents, expenseCents } = summary;
    const hasTotals = Object.keys(summary).length === 3 &&
      isSafeCents(incomeCents) && isSafeCents(expenseCents);
    if (!isMonth(id) || (!hasTotals && Object.keys(summary).length !== 1)) {
      throw new TypeError("Riepilogo mensile del backup non valido.");
    }
    months.set(id, { snapshots: 0, hasTotals });
  }
  for (const { date } of movements) {
    if (months.has(date.slice(0, 7))) throw new TypeError("Il backup contiene movimenti in un mese consolidato.");
  }
  for (const { effectiveDate } of snapshots) {
    const month = months.get(effectiveDate.slice(0, 7));
    if (month && ++month.snapshots > 2) throw new TypeError("Troppe fotografie in un mese consolidato del backup.");
  }
  for (const { snapshots, hasTotals } of months.values()) {
    if (!snapshots && !hasTotals) throw new TypeError("Mese consolidato senza dati nel backup.");
  }
  for (const template of recurringPlannedMovements) {
    if (template.lastGeneratedMonth !== undefined && !isMonth(template.lastGeneratedMonth)) {
      throw new TypeError("Mese di ultima generazione della ricorrenza non valido.");
    }
  }
  for (const { key, value } of settings) {
    if (key === SAFETY_COPY_KEY && value !== true) throw new TypeError("Stato della copia di sicurezza non valido.");
    if (key === PLANNED_BEFORE_KEY && (!isMonth(value) || plannedMovements.some(({ date }) => date.slice(0, 7) < value))) {
      throw new TypeError("Soglia di scadenza dei previsti non coerente.");
    }
  }
}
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
  for (const template of data[STORE.recurringPlannedMovements]) assertRecurringPlannedMovement(template);
  const occurrenceKeys = new Set();
  for (const movement of data[STORE.plannedMovements]) {
    assertPlannedMovement(movement);
    if (!categoryIds.has(movement.categoryId)) throw new TypeError("Categoria movimento previsto assente nel backup.");
    // Le istanze storiche conservano la provenienza anche dopo la rimozione del modello.
    if (movement.occurrenceKey != null) {
      if (occurrenceKeys.has(movement.occurrenceKey)) throw new TypeError("Occorrenza movimento previsto duplicata nel backup.");
      occurrenceKeys.add(movement.occurrenceKey);
    }
  }
  for (const category of data[STORE.categories]) if (!["income", "expense"].includes(category.kind) || typeof category.name !== "string" || !category.name.trim() || typeof category.archived !== "boolean") throw new TypeError("Categoria backup non valida.");
  for (const setting of data[STORE.settings]) if (typeof setting.key !== "string" || !setting.key) throw new TypeError("Impostazione backup non valida.");
}
