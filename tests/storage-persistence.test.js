import test from "node:test";
import assert from "node:assert/strict";
import { getStorageProtectionStatus, requestStorageProtection, STORAGE_PROTECTION_STATUS } from "../js/storage/persistence.js";

test("verifica lo stato di persistenza confermato dal browser", async () => {
  let checks = 0;
  const result = await getStorageProtectionStatus({ navigatorRef: { storage: { persisted: async () => { checks += 1; return true; }, persist: async () => true } }, isSecureContext: true });
  assert.equal(result.status, STORAGE_PROTECTION_STATUS.protected);
  assert.equal(checks, 1);
});

test("richiede la persistenza e usa la verifica successiva come esito effettivo", async () => {
  let requested = 0; let persistent = false;
  const result = await requestStorageProtection({ navigatorRef: { storage: { persist: async () => { requested += 1; persistent = true; return true; }, persisted: async () => persistent } }, isSecureContext: true });
  assert.equal(requested, 1);
  assert.equal(result.status, STORAGE_PROTECTION_STATUS.protected);
});

test("mantiene lo stato non protetto quando il browser non concede la richiesta", async () => {
  const result = await requestStorageProtection({ navigatorRef: { storage: { persist: async () => false, persisted: async () => false } }, isSecureContext: true });
  assert.equal(result.status, STORAGE_PROTECTION_STATUS.unprotected);
});

test("segnala funzione non disponibile fuori da un contesto sicuro o senza StorageManager", async () => {
  const insecure = await getStorageProtectionStatus({ navigatorRef: { storage: { persisted: async () => true, persist: async () => true } }, isSecureContext: false });
  const unsupported = await getStorageProtectionStatus({ navigatorRef: {}, isSecureContext: true });
  assert.deepEqual([insecure.status, insecure.reason], [STORAGE_PROTECTION_STATUS.unavailable, "non-secure-context"]);
  assert.deepEqual([unsupported.status, unsupported.reason], [STORAGE_PROTECTION_STATUS.unavailable, "unsupported"]);
});

test("gestisce gli errori di verifica e richiesta senza propagare eccezioni", async () => {
  const check = await getStorageProtectionStatus({ navigatorRef: { storage: { persisted: async () => { throw new Error("Safari"); }, persist: async () => true } }, isSecureContext: true });
  const request = await requestStorageProtection({ navigatorRef: { storage: { persisted: async () => false, persist: async () => { throw new Error("Denied"); } } }, isSecureContext: true });
  assert.deepEqual([check.status, check.reason], [STORAGE_PROTECTION_STATUS.unavailable, "check-failed"]);
  assert.deepEqual([request.status, request.reason], [STORAGE_PROTECTION_STATUS.unavailable, "request-failed"]);
});
