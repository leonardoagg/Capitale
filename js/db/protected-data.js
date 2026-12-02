import { PROTECTED_STORES, STORE } from "./schema.js";

export function recordSignature(record, { omitId = false } = {}) {
  if (record == null) return undefined;
  const { updatedAt, ...fields } = record;
  if (omitId) delete fields.id;
  return JSON.stringify(fields, (_, value) => {
    if (!value || Array.isArray(value) || Object.getPrototypeOf(value) !== Object.prototype) return value;
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, value[key]]));
  });
}

export function storeSignatures(name, records) {
  return records.map((record) => recordSignature(record, { omitId: name === STORE.snapshotItems })).sort();
}

export function protectedDataSignature(data) {
  return JSON.stringify(PROTECTED_STORES.map((name) => storeSignatures(name, data[name])));
}
