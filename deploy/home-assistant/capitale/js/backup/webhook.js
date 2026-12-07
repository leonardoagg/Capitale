import { createWebhookBackupSnapshot } from "./backup.js";
import { createBackupKeyCheck, encryptBackupWithKey, importBackupKey, verifyBackupKeyCheck } from "./crypto.js";
import { FINANCIAL_STORES, STORE, defaultCategories } from "../db/schema.js";
import { protectedDataSignature, storeSignatures } from "../db/protected-data.js";

const LOCK_NAME = "capitale:automatic-webhook-backup";
const INITIAL_RETRY = 15_000;
const MAX_RETRY = 15 * 60_000;
const TIMED_RETRIES = 5;

export class WebhookBackup {
  #database;
  #options;
  #listeners = new Set();
  #unsubscribe;
  #job;
  #queued = false;
  #manual = false;
  #sending = false;
  #stopped = false;
  #timer;
  #request;
  #viewVersion = 0;
  #sessionKey;
  #sessionEncryptionId;

  constructor(database, options = {}) {
    this.#database = database;
    this.#options = {
      fetch: (...args) => globalThis.fetch(...args),
      locks: globalThis.navigator?.locks,
      online: () => globalThis.navigator?.onLine !== false,
      visible: () => !globalThis.document?.hidden,
      now: Date.now,
      timeout: 20_000,
      setTimer: (callback, delay) => globalThis.setTimeout(callback, delay),
      clearTimer: (timer) => globalThis.clearTimeout(timer),
      ...options
    };
  }

  start() {
    if (this.#stopped || this.#unsubscribe) return Promise.resolve();
    this.#unsubscribe = this.#database.subscribeWebhookBackupState((reason) => {
      if (this.#stopped) return;
      this.#options.channel?.postMessage(reason);
      this.#onChange(reason);
    });
    this.#options.channel?.addEventListener("message", this.#onMessage);
    return this.wake();
  }

  stop() {
    this.#stopped = true;
    this.#unsubscribe?.();
    this.#options.channel?.close();
    this.#options.clearTimer(this.#timer);
    this.#request?.controller.abort();
    this.#sessionKey = undefined;
    this.#listeners.clear();
  }

  subscribe(listener) {
    this.#listeners.add(listener);
    void this.refresh();
    return () => this.#listeners.delete(listener);
  }

  async refresh() {
    const version = ++this.#viewVersion;
    try {
      const state = await this.#database.getWebhookBackupState();
      if (!this.#listeners.size || this.#stopped) return;
      const key = state.encryptionId ? await this.#getKey(state) : undefined;
      const view = this.#view(state, key);
      if (version === this.#viewVersion) this.#publish(view);
    } catch {
      if (version === this.#viewVersion) this.#publish({ status: "storage" });
    }
  }

  async getDestination() {
    return (await this.#database.getWebhookBackupState()).destination ?? "";
  }

  async setEnabled(enabled) {
    await this.#database.updateWebhookBackupState((state) => {
      if (Boolean(state.enabled) === enabled) return state;
      return { ...state, enabled, configId: crypto.randomUUID(), failure: null };
    }, { reason: "configuration" });
  }

  async setDestination(value) {
    const destination = validateDestination(value);
    await this.#database.updateWebhookBackupState((state) => {
      if (state.destination === destination) return state;
      const configId = crypto.randomUUID();
      return {
        ...state, destination, configId, confirmedRestoreRevision: null,
        acceptedRevision: undefined, acceptedFingerprint: undefined,
        acceptedEncryptionId: undefined, acceptedRestoreRevision: undefined,
        lastAcceptedAt: null, failure: null
      };
    }, { reason: "configuration" });
  }

  async setPassword(password) {
    const initial = await this.#database.getWebhookBackupState();
    const key = await importBackupKey(password);
    const encryptionId = crypto.randomUUID();
    let expected = initial;
    const save = (keyCheck, encryptionKey) => this.#database.updateWebhookBackupState((state) => {
      if (!sameConfiguration(expected, state)) throw new Error("La configurazione è cambiata. Riprova.");
      return { ...state, encryptionId, keyCheck, configId: encryptionId, failure: null };
    }, { encryptionKey, reason: "configuration" });

    try {
      expected = await save(null, { encryptionId, key });
      const stored = await this.#database.getWebhookBackupKey();
      // Alcuni browser accettano la scrittura ma non restituiscono la chiave.
      if (stored?.encryptionId === encryptionId && usableKey(stored.key)) return;
    } catch (error) {
      if (!causedByCloneError(error)) throw error;
    }
    const keyCheck = await createBackupKeyCheck(key);
    await save(keyCheck, null);
    this.#sessionKey = key;
    this.#sessionEncryptionId = encryptionId;
    void this.refresh();
  }

  async unlock(password) {
    const state = await this.#database.getWebhookBackupState();
    if (!state.keyCheck) throw new Error("Configura la password di cifratura.");
    const key = await importBackupKey(password);
    if (!await verifyBackupKeyCheck(state.keyCheck, key)) throw new Error("Password errata.");
    this.#sessionEncryptionId = state.encryptionId;
    this.#sessionKey = key;
    await this.wake();
  }

  async sendNow(confirmation) {
    if (confirmation) {
      await this.#database.updateWebhookBackupState((state) => {
        if (!sameConfiguration(state, confirmation) || !state.enabled || !state.destination || !state.encryptionId) {
          throw new Error("La configurazione è cambiata. Conferma di nuovo l’invio.");
        }
        return { ...state, confirmedRestoreRevision: restoreRevision(state), failure: null };
      });
    }
    return this.wake({ manual: true });
  }

  wake({ manual = false } = {}) {
    if (this.#stopped) return Promise.resolve();
    this.#options.clearTimer(this.#timer);
    this.#queued = true;
    this.#manual ||= manual;
    this.#job ??= this.#drain();
    return this.#job;
  }

  #onMessage = (event) => this.#onChange(event.data);

  #onChange(reason) {
    if (this.#stopped) return;
    if (reason === "edit" || reason === "consolidation") void this.wake();
    else void this.refresh();
    if (reason === "restore" || reason === "configuration") {
      this.#options.clearTimer(this.#timer);
      void this.#abortObsoleteRequest();
    }
  }

  async #drain() {
    try {
      do {
        while (this.#queued && !this.#stopped) {
          this.#queued = false;
          const manual = this.#manual;
          this.#manual = false;
          const state = await this.#database.getWebhookBackupState();
          if (this.#eligible(state, manual) && this.#options.locks && await this.#getKey(state)) {
            await this.#options.locks.request(LOCK_NAME, () => this.#attempt(manual));
          }
        }
        await this.refresh();
      } while (this.#queued && !this.#stopped);
    } catch {
      this.#publish({ status: "storage" });
    } finally {
      this.#job = undefined;
      if (this.#queued && !this.#stopped) void this.wake();
    }
  }

  #eligible(state, manual) {
    return !this.#stopped && this.#options.visible() && this.#options.online()
      && state.enabled && state.destination && confirmed(state)
      && needsSend(state, manual)
      && (manual || state.failure?.code !== "empty" || state.failure.revision !== state.revision);
  }

  async #attempt(manual) {
    const latest = await this.#database.getWebhookBackupState();
    if (!this.#eligible(latest, manual)) return;
    if (!manual && latest.failure?.code !== "empty" && latest.failure?.retryAt > this.#options.now()) {
      if (latest.failure.attempt <= TIMED_RETRIES) this.#schedule(latest.failure.retryAt);
      return;
    }

    const { backup, webhook: state } = await createWebhookBackupSnapshot(this.#database, new Date(this.#options.now()));
    if (!sameConfiguration(state, latest) || !this.#eligible(state, manual)) return;
    const key = await this.#getKey(state);
    if (!key) return;
    if (state.acceptedRestoreRevision !== restoreRevision(state) && isPristine(backup.data)) {
      return this.#markFailure(state, "empty");
    }

    this.#sending = true;
    void this.refresh();
    try {
      const signature = new TextEncoder().encode(protectedDataSignature(backup.data));
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", signature));
      const fingerprint = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
      if (state.acceptedFingerprint === fingerprint && state.acceptedEncryptionId === state.encryptionId
        && state.acceptedRestoreRevision === restoreRevision(state)) {
        await this.#acknowledge(state, fingerprint, false);
        return;
      }

      let envelope;
      try {
        envelope = await encryptBackupWithKey(backup, key);
      } catch {
        await this.#markFailure(state, "preparation");
        return;
      }
      const current = await this.#database.getWebhookBackupState();
      if (!sameConfiguration(state, current) || !this.#eligible(current, manual)) return;
      if (state.revision !== current.revision) {
        this.#queued = true;
        this.#manual ||= manual;
        return;
      }
      const failure = await this.#post(state, envelope);
      if (failure) await this.#markFailure(state, failure);
      else await this.#acknowledge(state, fingerprint, true);
    } finally {
      this.#sending = false;
    }
  }

  async #abortObsoleteRequest() {
    const request = this.#request;
    if (!request) return;
    try {
      const current = await this.#database.getWebhookBackupState();
      if (!sameConfiguration(request.state, current)) request.controller.abort();
    } catch { /* Il timeout resta attivo. */ }
  }

  async #post(state, envelope) {
    const controller = new AbortController();
    this.#request = { state, controller };
    let timedOut = false;
    const timeout = this.#options.setTimer(() => {
      timedOut = true;
      controller.abort();
    }, this.#options.timeout);
    try {
      const response = await this.#options.fetch(state.destination, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(envelope),
        credentials: "omit",
        mode: "cors",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: controller.signal
      });
      if (timedOut) return "timeout";
      if (response.ok && !response.redirected && response.type !== "opaque") return null;
      return response.status === 413 ? "too-large" : "http";
    } catch {
      return timedOut ? "timeout" : "network";
    } finally {
      this.#options.clearTimer(timeout);
      this.#request = undefined;
    }
  }

  async #acknowledge(sent, fingerprint, wasSent) {
    const next = await this.#database.updateWebhookBackupState((state) => {
      if (!sameConfiguration(sent, state)) return state;
      return {
        ...state, acceptedRevision: sent.revision, acceptedFingerprint: fingerprint,
        acceptedEncryptionId: sent.encryptionId, acceptedRestoreRevision: restoreRevision(sent),
        lastAcceptedAt: wasSent ? new Date(this.#options.now()).toISOString() : state.lastAcceptedAt, failure: null
      };
    });
    if (sameConfiguration(sent, next) && needsSend(next, false)) this.#queued = true;
  }

  async #markFailure(sent, code) {
    const next = await this.#database.updateWebhookBackupState((state) => {
      if (!sameConfiguration(sent, state)) return state;
      const attempt = (state.failure?.attempt ?? 0) + 1;
      const retryAt = this.#options.now() + Math.min(INITIAL_RETRY * 2 ** (attempt - 1), MAX_RETRY);
      return { ...state, failure: { code, attempt, retryAt, revision: sent.revision } };
    });
    if (sameConfiguration(sent, next) && code !== "empty" && next.failure.attempt <= TIMED_RETRIES) {
      this.#schedule(next.failure.retryAt);
    }
  }

  #schedule(retryAt) {
    if (this.#stopped || !this.#options.visible()) return;
    this.#options.clearTimer(this.#timer);
    this.#timer = this.#options.setTimer(() => void this.wake(), Math.max(0, retryAt - this.#options.now()));
  }

  async #getKey(state) {
    if (state.encryptionId === this.#sessionEncryptionId && this.#sessionKey) return this.#sessionKey;
    if (!state.encryptionId || state.keyCheck) return undefined;
    const record = await this.#database.getWebhookBackupKey();
    if (record?.encryptionId === state.encryptionId && usableKey(record.key)) return record.key;
  }

  #view(state, key) {
    const pending = state.revision !== (state.acceptedRevision ?? 0);
    const confirmation = state.destination && !confirmed(state)
      ? { configId: state.configId, restoreRevision: restoreRevision(state) }
      : null;
    const view = {
      enabled: Boolean(state.enabled), configured: Boolean(state.destination), hasPassword: Boolean(state.encryptionId),
      sessionOnly: Boolean(state.keyCheck), confirmation, pending,
      lastAcceptedAt: state.lastAcceptedAt, canSend: false, status: "disabled"
    };
    if (!state.enabled) return view;
    if (!state.destination || !state.encryptionId) return { ...view, status: "configuration" };
    if (!this.#options.locks || !globalThis.crypto?.subtle) return { ...view, status: "unsupported" };
    if (!key) return { ...view, status: state.keyCheck ? "locked" : "key-unavailable" };
    if (this.#sending) return { ...view, status: "sending" };
    if (confirmation) return { ...view, status: restoreRevision(state) ? "confirm-restore" : "confirm", canSend: true };
    const failure = state.failure;
    if (failure?.code === "empty" && failure.revision === state.revision) return { ...view, status: "empty" };
    const canSend = needsSend(state, true);
    if (canSend && !this.#options.online()) return { ...view, status: "offline", canSend };
    if (failure && failure.code !== "empty") return { ...view, status: failure.code, canSend };
    return { ...view, status: pending || !state.lastAcceptedAt ? "pending" : "accepted", canSend };
  }

  #publish(view) {
    for (const listener of this.#listeners) listener(view);
  }
}

function confirmed(state) {
  return state.confirmedRestoreRevision === restoreRevision(state);
}

function restoreRevision(state) {
  return state.restoreRevision ?? 0;
}

function sameConfiguration(left, right) {
  return left.configId === right.configId && restoreRevision(left) === restoreRevision(right);
}

function needsSend(state, manual) {
  return state.acceptedRevision !== state.revision || state.acceptedRestoreRevision !== restoreRevision(state)
    || (manual && state.acceptedEncryptionId !== state.encryptionId);
}

function usableKey(key) {
  return key?.algorithm?.name === "PBKDF2" && key.extractable === false && key.usages?.includes("deriveKey");
}

function causedByCloneError(error) {
  return error?.name === "DataCloneError" || error?.cause?.name === "DataCloneError";
}

function isPristine(data) {
  if (FINANCIAL_STORES.some((name) => data[name].length > 0)) return false;
  const current = storeSignatures(STORE.categories, data[STORE.categories]);
  const defaults = storeSignatures(STORE.categories, defaultCategories());
  return current.length === defaults.length && current.every((value, index) => value === defaults[index]);
}

function validateDestination(value) {
  const destination = value.trim();
  try {
    const parsed = new URL(destination);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password && /^https:\/\//i.test(destination)
      && !/[\u0000-\u0020\u007f]/.test(destination)) return destination;
  } catch { /* Il valore riservato resta fuori dai messaggi di errore. */ }
  throw new TypeError("Inserisci un URL HTTPS completo, senza credenziali integrate nell’indirizzo.");
}
