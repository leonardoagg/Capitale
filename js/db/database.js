import { DB_NAME, DB_VERSION, STORE, FINANCIAL_STORES, PROTECTED_STORES, EXPORTED_STORES, createSchema, defaultCategories, upgradeSchema } from "./schema.js";
import { assertMovement, assertPlannedMovement, assertPosition } from "../domain/validation.js";
import { balanceAfterMovement, isAssistantAccount, matchesMovementCategory } from "../domain/account-movement-assistant.js";
import { plannedInstanceFromTemplate } from "../domain/movements.js";
import { todayCivilDate } from "../domain/date.js";
import { latestSnapshotForDate, snapshotItemsFor } from "../domain/wealth.js";
import { recordSignature, storeSignatures } from "./protected-data.js";

const WEALTH_STORES = [STORE.positions, STORE.snapshots, STORE.snapshotItems];
const PLANNING_STORES = [STORE.plannedMovements, STORE.recurringPlannedMovements];
const WEBHOOK_STATE_KEY = "backup.webhook";
const WEBHOOK_KEY = "backup.webhook.key";
const EMPTY_WEBHOOK_STATE = Object.freeze({ revision: 0 });

export class DatabaseError extends Error {
  constructor(message, cause) { super(message, { cause }); this.name = "DatabaseError"; }
}

export class CapitaleDatabase {
  #db;
  #webhookListeners = new Set();

  static async open({ indexedDB = globalThis.indexedDB, databaseName = DB_NAME } = {}) {
    if (!indexedDB) throw new DatabaseError("IndexedDB non è disponibile in questo browser.");
    const request = indexedDB.open(databaseName, DB_VERSION);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion === 0) createSchema(request.result, request.transaction);
      else upgradeSchema(request.result, event.oldVersion);
    };
    const database = await requestToPromise(request, "Impossibile aprire il database locale.");
    database.onversionchange = () => database.close();
    return new CapitaleDatabase(database);
  }

  constructor(database) { this.#db = database; }
  close() { this.#db.close(); }

  async get(storeName, id) {
    return this.#run(storeName, "readonly", (store) => requestToPromise(store.get(id), "Lettura locale non riuscita."));
  }

  async getAll(storeName) {
    return this.#run(storeName, "readonly", (store) => requestToPromise(store.getAll(), "Lettura locale non riuscita."));
  }

  async put(storeName, value) {
    if (PROTECTED_STORES.includes(storeName)) {
      await this.#writeProtected([storeName], ({ put }) => put(storeName, value));
      return value.id;
    }
    return this.#run(storeName, "readwrite", (store) => requestToPromise(store.put(value), "Salvataggio locale non riuscito."));
  }

  async delete(storeName, id) {
    if (PROTECTED_STORES.includes(storeName)) {
      return this.#writeProtected([storeName], ({ remove }) => remove(storeName, id));
    }
    return this.#run(storeName, "readwrite", (store) => requestToPromise(store.delete(id), "Eliminazione locale non riuscita."));
  }

  async getAllByIndex(storeName, indexName, query = null) {
    return this.#run(storeName, "readonly", (store) => requestToPromise(store.index(indexName).getAll(query), "Lettura locale non riuscita."));
  }

  async saveWealthSnapshot(options) {
    return this.#writeWealthSnapshot(options);
  }

  async deleteWealthPosition(options) {
    return this.#writeWealthSnapshot(options);
  }

  async updateWealthSnapshot(options) {
    return this.#writeWealthSnapshot({ ...options, replaceSnapshotId: options.snapshot.id });
  }

  async #writeWealthSnapshot({ positions = [], positionId, snapshot, snapshotItems, replaceSnapshotId = null }) {
    return this.#writeProtected(WEALTH_STORES, (writer) => {
      if (positionId !== undefined) writer.remove(STORE.positions, positionId);
      this.#queueWealthSnapshot(writer, { positions, snapshot, snapshotItems, replaceSnapshotId });
    });
  }

  #queueWealthSnapshot({ store, put, changed, read }, { positions, snapshot, snapshotItems, replaceSnapshotId }) {
    for (const position of positions) put(STORE.positions, position);
    if (replaceSnapshotId === null) {
      store(STORE.snapshots).add(snapshot);
      changed();
    } else {
      put(STORE.snapshots, snapshot);
    }

    const items = store(STORE.snapshotItems);
    const replaceItems = (previous) => {
      for (const item of previous) items.delete(item.id);
      for (const item of snapshotItems) items.add(item);
      if (!sameSnapshotItems(previous, snapshotItems)) changed();
    };
    if (replaceSnapshotId === null) {
      replaceItems([]);
    } else {
      read(items.index("by-snapshot").getAll(replaceSnapshotId), replaceItems);
    }
  }

  async saveCurrentPosition(position, { editing, createId }) {
    return this.#writeDailyPosition(position.id, { now: position.updatedAt, createId }, (previous) => {
      if (editing ? !previous || previous.status === "archived" : previous) {
        throw new TypeError("La posizione è cambiata. Riapri la schermata e riprova.");
      }
      return { position, result: previous };
    });
  }

  async applyMovementToBalance({ expected, movement, createId, now = new Date().toISOString() }) {
    assertMovement(movement);
    if (typeof expected?.id !== "string" || !expected.id || !isAssistantAccount(expected) ||
        !Number.isSafeInteger(expected.currentValueCents)) {
      throw new TypeError("Conto o saldo di riferimento non valido.");
    }
    return this.#writeDailyPosition(expected.id, { now, createId }, (current) => {
      if (!isAssistantAccount(current)) return { result: { status: "unavailable" } };
      if (current.currentValueCents !== expected.currentValueCents || current.type !== expected.type) {
        return { result: { status: "changed", account: current } };
      }
      const { newValueCents } = balanceAfterMovement(current.currentValueCents, movement);
      return {
        position: { ...current, currentValueCents: newValueCents, valuedOn: todayCivilDate(new Date(now)), updatedAt: now },
        result: { status: "saved" }
      };
    });
  }

  async #writeDailyPosition(id, { now, createId }, update) {
    const effectiveDate = todayCivilDate(new Date(now));
    let result;
    await this.#writeProtected(WEALTH_STORES, (writer) => {
      const { store, read } = writer;
      read(store(STORE.positions).getAll(), (positions) => {
        const next = update(positions.find((position) => position.id === id));
        result = next.result;
        if (!next.position) return;
        assertPosition(next.position);
        const active = positions.filter((position) => position.id !== id && position.status !== "archived");
        active.push(next.position);
        read(store(STORE.snapshots).index("by-effective-date").getAll(effectiveDate), (snapshots) => {
          const previous = latestSnapshotForDate(snapshots, effectiveDate);
          const snapshotId = previous?.id ?? createId();
          this.#queueWealthSnapshot(writer, {
            positions: [next.position],
            snapshot: { id: snapshotId, effectiveDate, createdAt: previous?.createdAt ?? now, updatedAt: now },
            snapshotItems: snapshotItemsFor(snapshotId, active, createId),
            replaceSnapshotId: previous?.id ?? null
          });
        });
      });
    });
    return result;
  }

  async addAssistedMovement(movement) {
    assertMovement(movement);
    if (typeof movement.id !== "string" || !movement.id) throw new TypeError("Identificatore movimento non valido.");
    let categoryIsValid = false;
    await this.#writeProtected([STORE.movements, STORE.categories], ({ store, read, changed }) => {
      read(store(STORE.categories).get(movement.categoryId), (category) => {
        categoryIsValid = matchesMovementCategory(category, movement);
        if (!categoryIsValid) return;
        store(STORE.movements).add(movement);
        changed();
      });
    });
    if (!categoryIsValid) throw new TypeError("Scegli una categoria attiva compatibile con il movimento.");
  }

  async deleteWealthSnapshot(snapshotId) {
    return this.#writeProtected([STORE.snapshots, STORE.snapshotItems], ({ store, remove, read }) => {
      remove(STORE.snapshots, snapshotId);
      read(store(STORE.snapshotItems).index("by-snapshot").openKeyCursor(snapshotId), (cursor) => {
        if (!cursor) return;
        remove(STORE.snapshotItems, cursor.primaryKey);
        cursor.continue();
      });
    });
  }

  async clearAllFinancialData() {
    return this.#writeProtected(FINANCIAL_STORES, ({ store, changed, read }) => {
      for (const name of FINANCIAL_STORES) {
        const archive = store(name);
        read(archive.count(), (count) => {
          if (!count) return;
          archive.clear();
          changed("restore");
        });
      }
    });
  }

  async clearAllData() {
    await this.#run(Object.values(STORE), "readwrite", (stores) => {
      for (const store of stores) store.clear();
      const categories = stores.find(({ name }) => name === STORE.categories);
      for (const category of defaultCategories()) categories.put(category);
    });
    this.#notifyWebhookState("restore");
  }

  async exportData() {
    return (await this.#readExport(false)).data;
  }

  async readWebhookBackupSnapshot() {
    return this.#readExport(true);
  }

  async #readExport(includeWebhookState) {
    const names = includeWebhookState ? [...EXPORTED_STORES, STORE.security] : EXPORTED_STORES;
    return this.#run(names, "readonly", async (stores) => {
      const byName = new Map(stores.map((store) => [store.name, store]));
      const entries = Promise.all(EXPORTED_STORES.map(async (name) => {
        const records = await requestToPromise(byName.get(name).getAll(), "Lettura del backup non riuscita.");
        return [name, records];
      }));
      const state = includeWebhookState
        ? requestToPromise(byName.get(STORE.security).get(WEBHOOK_STATE_KEY), "Stato del backup non disponibile.")
        : undefined;
      const [data, record] = await Promise.all([entries, state]);
      return { data: Object.fromEntries(data), webhook: record?.value ?? EMPTY_WEBHOOK_STATE };
    });
  }

  async replaceExportedData(data) {
    return this.#writeProtected(EXPORTED_STORES, ({ store, changed }) => {
      for (const name of EXPORTED_STORES) store(name).clear();
      for (const name of EXPORTED_STORES) {
        const archive = store(name);
        for (const record of data[name] ?? []) archive.put(record);
      }
      changed("restore");
    });
  }

  async getWebhookBackupState() {
    return (await this.get(STORE.security, WEBHOOK_STATE_KEY))?.value ?? EMPTY_WEBHOOK_STATE;
  }

  async getWebhookBackupKey() {
    return (await this.get(STORE.security, WEBHOOK_KEY))?.value;
  }

  async updateWebhookBackupState(update, { encryptionKey, reason = "state" } = {}) {
    let next;
    let didWrite = false;
    await this.#run(STORE.security, "readwrite", (store) => new Promise((resolve, reject) => {
      const request = store.get(WEBHOOK_STATE_KEY);
      request.onerror = () => reject(new DatabaseError("Stato del backup non disponibile.", request.error));
      request.onsuccess = () => {
        const current = request.result?.value ?? EMPTY_WEBHOOK_STATE;
        try {
          next = update(current);
          if (next !== current) {
            store.put({ key: WEBHOOK_STATE_KEY, value: next });
            if (encryptionKey === null) store.delete(WEBHOOK_KEY);
            else if (encryptionKey !== undefined) store.put({ key: WEBHOOK_KEY, value: encryptionKey });
            didWrite = true;
          }
          resolve();
        } catch (error) {
          store.transaction.abort();
          reject(error);
        }
      };
    }));
    if (didWrite) this.#notifyWebhookState(reason);
    return next;
  }

  subscribeWebhookBackupState(listener) {
    this.#webhookListeners.add(listener);
    return () => this.#webhookListeners.delete(listener);
  }

  #notifyWebhookState(reason) {
    for (const listener of this.#webhookListeners) queueMicrotask(() => listener(reason));
  }

  async #writeProtected(names, action) {
    let transaction;
    try { transaction = this.#db.transaction([...names, STORE.security], "readwrite"); }
    catch (error) { throw new DatabaseError("Transazione locale non disponibile.", error); }
    const completion = transactionDone(transaction);
    const store = (name) => transaction.objectStore(name);
    let changeReason;
    let callbackError;
    // Le scritture derivate da una lettura restano nel callback attivo di IndexedDB.
    const read = (request, apply) => {
      request.onsuccess = () => {
        try { apply(request.result); }
        catch (error) {
          callbackError = error;
          transaction.abort();
        }
      };
    };
    const changed = (reason = "edit") => {
      if (changeReason) return;
      changeReason = reason;
      const local = store(STORE.security);
      read(local.get(WEBHOOK_STATE_KEY), (record) => {
        const current = record?.value ?? EMPTY_WEBHOOK_STATE;
        const next = { ...current, revision: current.revision + 1 };
        if (reason === "restore") {
          next.restoreRevision = next.revision;
          next.failure = null;
        }
        local.put({ key: WEBHOOK_STATE_KEY, value: next });
      });
    };
    const put = (name, value) => {
      const archive = store(name);
      read(archive.get(value.id), (previous) => {
        archive.put(value);
        if (recordSignature(previous) !== recordSignature(value)) changed();
      });
    };
    const remove = (name, id) => {
      const archive = store(name);
      read(archive.getKey(id), (key) => {
        if (key === undefined) return;
        archive.delete(id);
        changed();
      });
    };
    try {
      const result = action({ store, put, remove, changed, read });
      await completion;
      if (changeReason) this.#notifyWebhookState(changeReason);
      return result;
    } catch (error) {
      try { transaction.abort(); } catch { /* transaction completed */ }
      if (!callbackError && error instanceof DatabaseError) throw error;
      throw new DatabaseError("Scrittura dei dati locali non riuscita.", callbackError ?? error);
    }
  }

  async saveRecurringPlannedMovement(template, { month, now = new Date().toISOString(), createId }) {
    if (!/^\d{4}-\d{2}$/.test(month) || month !== todayCivilDate(new Date(now)).slice(0, 7) || typeof createId !== "function") {
      throw new TypeError("Mese o generatore identificatori non valido.");
    }
    return this.#writeProtected(PLANNING_STORES, ({ store, put, changed }) => {
      put(STORE.recurringPlannedMovements, template);
      this.#materializeTemplates(store(STORE.plannedMovements), [template], { month, now, createId }, changed, []);
    });
  }

  async materializeRecurringPlannedMovements({ month, now = new Date().toISOString(), createId }) {
    if (!/^\d{4}-\d{2}$/.test(month) || typeof createId !== "function") throw new TypeError("Mese o generatore identificatori non valido.");
    if (month !== todayCivilDate(new Date(now)).slice(0, 7)) return [];
    return this.#writeProtected(PLANNING_STORES, ({ store, changed }) => {
      const created = [];
      const request = store(STORE.recurringPlannedMovements).getAll();
      request.onsuccess = () => this.#materializeTemplates(store(STORE.plannedMovements), request.result, { month, now, createId }, changed, created);
      return created;
    });
  }

  #materializeTemplates(plannedStore, templates, { month, now, createId }, changed, created) {
    for (const template of templates) {
      if (!template.active || template.startsOn.slice(0, 7) > month) continue;
      const occurrenceKey = `${template.id}:${month}`;
      const lookup = plannedStore.index("by-occurrence").get(occurrenceKey);
      lookup.onsuccess = () => {
        if (lookup.result) return;
        try {
          const planned = plannedInstanceFromTemplate(template, month, { id: createId(), now, occurrenceKey });
          assertPlannedMovement(planned);
          plannedStore.add(planned);
          created.push(planned);
          changed();
        } catch { plannedStore.transaction.abort(); }
      };
    }
  }

  async registerPlannedMovement({ plannedId, movementId, now = new Date().toISOString() }) {
    if (typeof plannedId !== "string" || !plannedId || typeof movementId !== "string" || !movementId) throw new TypeError("Identificatore movimento non valido.");
    let movement;
    await this.#writeProtected([STORE.plannedMovements, STORE.movements], ({ store, read, changed }) => {
      const plannedStore = store(STORE.plannedMovements);
      read(plannedStore.get(plannedId), (planned) => {
        if (!planned) throw new TypeError("Movimento previsto non trovato.");
        assertPlannedMovement(planned);
        movement = { id: movementId, kind: planned.kind, amountCents: planned.amountCents, categoryId: planned.categoryId, date: planned.date, description: planned.description, createdAt: now, updatedAt: now };
        if (planned.kind === "expense") movement.expenseType = planned.expenseType;
        assertMovement(movement);
        store(STORE.movements).add(movement);
        plannedStore.delete(plannedId);
        changed();
      });
    });
    return movement;
  }

  async #run(storeNames, mode, action) {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    let transaction;
    try { transaction = this.#db.transaction(names, mode); } catch (error) { throw new DatabaseError("Transazione locale non disponibile.", error); }
    const stores = names.map((name) => transaction.objectStore(name));
    const completion = transactionDone(transaction);
    try {
      const result = await action(Array.isArray(storeNames) ? stores : stores[0]);
      await completion;
      return result;
    } catch (error) {
      try { transaction.abort(); } catch { /* transaction completed */ }
      throw error;
    }
  }
}

function sameSnapshotItems(previous, next) {
  if (previous.length !== next.length) return false;
  const nextItems = storeSignatures(STORE.snapshotItems, next);
  return storeSignatures(STORE.snapshotItems, previous).every((item, index) => item === nextItems[index]);
}

function requestToPromise(request, message) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new DatabaseError(message, request.error));
  });
}

function transactionDone(transaction) {
  const completion = new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(new DatabaseError("La transazione locale è stata annullata.", transaction.error));
    transaction.onerror = () => reject(new DatabaseError("La transazione locale non è riuscita.", transaction.error));
  });
  // La transazione può fallire prima che il chiamante raggiunga il relativo await.
  // Manteniamo la rejection per il chiamante evitando segnalazioni globali premature.
  completion.catch(() => {});
  return completion;
}
