const STATUS = Object.freeze({
  protected: "protected",
  unprotected: "unprotected",
  unavailable: "unavailable"
});

function unavailable(reason, error = null) {
  return { status: STATUS.unavailable, reason, error };
}

function storageManager(navigatorRef, isSecureContext) {
  if (!isSecureContext) return unavailable("non-secure-context");
  const storage = navigatorRef?.storage;
  if (typeof storage?.persisted !== "function" || typeof storage?.persist !== "function") return unavailable("unsupported");
  return storage;
}

/** Returns the verified browser storage-protection state without changing data. */
export async function getStorageProtectionStatus({ navigatorRef = globalThis.navigator, isSecureContext = globalThis.isSecureContext } = {}) {
  const storage = storageManager(navigatorRef, isSecureContext);
  if (storage.status) return storage;
  try {
    return { status: await storage.persisted() ? STATUS.protected : STATUS.unprotected, reason: null, error: null };
  } catch (error) {
    return unavailable("check-failed", error);
  }
}

/** Requests persistence, then verifies the effective browser state. */
export async function requestStorageProtection({ navigatorRef = globalThis.navigator, isSecureContext = globalThis.isSecureContext } = {}) {
  const storage = storageManager(navigatorRef, isSecureContext);
  if (storage.status) return storage;
  try {
    await storage.persist();
  } catch (error) {
    return unavailable("request-failed", error);
  }
  return getStorageProtectionStatus({ navigatorRef, isSecureContext });
}

export { STATUS as STORAGE_PROTECTION_STATUS };
