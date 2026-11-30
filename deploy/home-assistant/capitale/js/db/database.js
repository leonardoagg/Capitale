import { DB_NAME, DB_VERSION, STORE, createSchema, defaultCategories, upgradeSchema } from "./schema.js";
import { assertMovement, assertPlannedMovement } from "../domain/validation.js";
import { plannedInstanceFromTemplate } from "../domain/movements.js";
import { todayCivilDate } from "../domain/date.js";

export class DatabaseError extends Error {
  constructor(message, cause) { super(message, { cause }); this.name = "DatabaseError"; }
}

export class CapitaleDatabase {
  #db;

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
    return this.#run(storeName, "readwrite", (store) => requestToPromise(store.put(value), "Salvataggio locale non riuscito."));
  }

  async delete(storeName, id) {
    return this.#run(storeName, "readwrite", (store) => requestToPromise(store.delete(id), "Eliminazione locale non riuscita."));
  }

  async getAllByIndex(storeName, indexName, query = null) {
    return this.#run(storeName, "readonly", (store) => requestToPromise(store.index(indexName).getAll(query), "Lettura locale non riuscita."));
  }

  async saveWealthSnapshot({ positions, snapshot, snapshotItems, replaceSnapshotId = null }) {
    const names = [STORE.positions, STORE.snapshots, STORE.snapshotItems];
    let transaction;
    try { transaction = this.#db.transaction(names, "readwrite"); } catch (error) { throw new DatabaseError("Transazione patrimoniale non disponibile.", error); }
    const completion = transactionDone(transaction);
    try {
      const positionStore = transaction.objectStore(STORE.positions);
      const snapshotStore = transaction.objectStore(STORE.snapshots);
      const itemStore = transaction.objectStore(STORE.snapshotItems);
      const writeSnapshot = () => {
        for (const position of positions) positionStore.put(position);
        snapshotStore.put(snapshot);
        for (const item of snapshotItems) itemStore.put(item);
      };
      if (replaceSnapshotId) {
        const request = itemStore.index("by-snapshot").openCursor(IDBKeyRange.only(replaceSnapshotId));
        request.onsuccess = () => { const cursor = request.result; if (cursor) { cursor.delete(); cursor.continue(); } else writeSnapshot(); };
        request.onerror = () => transaction.abort();
      } else writeSnapshot();
      await completion;
    } catch (error) {
      try { transaction.abort(); } catch { /* transaction already completed */ }
      throw error instanceof DatabaseError ? error : new DatabaseError("Salvataggio dello storico patrimoniale non riuscito.", error);
    }
  }

  async deleteWealthPosition({ positionId, snapshot, snapshotItems, replaceSnapshotId = null }) {
    const names = [STORE.positions, STORE.snapshots, STORE.snapshotItems];
    const transaction = this.#db.transaction(names, "readwrite"); const completion = transactionDone(transaction);
    try {
      const positionStore = transaction.objectStore(STORE.positions); const snapshotStore = transaction.objectStore(STORE.snapshots); const itemStore = transaction.objectStore(STORE.snapshotItems);
      const write = () => { positionStore.delete(positionId); snapshotStore.put(snapshot); for (const item of snapshotItems) itemStore.put(item); };
      if (replaceSnapshotId) { const request = itemStore.index("by-snapshot").openCursor(IDBKeyRange.only(replaceSnapshotId)); request.onsuccess = () => { const cursor = request.result; if (cursor) { cursor.delete(); cursor.continue(); } else write(); }; request.onerror = () => transaction.abort(); } else write();
      await completion;
    } catch (error) { try { transaction.abort(); } catch { /* complete */ } throw new DatabaseError("Cancellazione posizione non riuscita.", error); }
  }

  async updateWealthSnapshot({ snapshot, snapshotItems, positions = [] }) {
    const names = [STORE.positions, STORE.snapshots, STORE.snapshotItems];
    let transaction;
    try { transaction = this.#db.transaction(names, "readwrite"); } catch (error) { throw new DatabaseError("Transazione per la correzione dello storico non disponibile.", error); }
    const completion = transactionDone(transaction);
    try {
      const positionStore = transaction.objectStore(STORE.positions);
      const snapshotStore = transaction.objectStore(STORE.snapshots);
      const itemStore = transaction.objectStore(STORE.snapshotItems);
      const request = itemStore.index("by-snapshot").openCursor(IDBKeyRange.only(snapshot.id));
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) { cursor.delete(); cursor.continue(); return; }
        for (const position of positions) positionStore.put(position);
        snapshotStore.put(snapshot);
        for (const item of snapshotItems) itemStore.put(item);
      };
      request.onerror = () => transaction.abort();
      await completion;
    } catch (error) {
      try { transaction.abort(); } catch { /* transaction already completed */ }
      throw error instanceof DatabaseError ? error : new DatabaseError("Correzione dello storico patrimoniale non riuscita.", error);
    }
  }

  async deleteWealthSnapshot(snapshotId) {
    const names = [STORE.snapshots, STORE.snapshotItems];
    let transaction;
    try { transaction = this.#db.transaction(names, "readwrite"); } catch (error) { throw new DatabaseError("Transazione per l'eliminazione dello storico non disponibile.", error); }
    const completion = transactionDone(transaction);
    try {
      const snapshotStore = transaction.objectStore(STORE.snapshots);
      const itemStore = transaction.objectStore(STORE.snapshotItems);
      const request = itemStore.index("by-snapshot").openCursor(IDBKeyRange.only(snapshotId));
      request.onsuccess = () => {
        const cursor = request.result;
        if (cursor) { cursor.delete(); cursor.continue(); return; }
        snapshotStore.delete(snapshotId);
      };
      request.onerror = () => transaction.abort();
      await completion;
    } catch (error) {
      try { transaction.abort(); } catch { /* transaction already completed */ }
      throw error instanceof DatabaseError ? error : new DatabaseError("Eliminazione dello storico patrimoniale non riuscita.", error);
    }
  }

  async clearAllFinancialData() {
    return this.#run([STORE.positions, STORE.snapshots, STORE.snapshotItems, STORE.movements, STORE.plannedMovements, STORE.recurringPlannedMovements], "readwrite", (stores) =>
      Promise.all(stores.map((store) => requestToPromise(store.clear(), "Pulizia locale non riuscita."))));
  }

  async clearAllData() {
    const stores = Object.values(STORE); const transaction = this.#db.transaction(stores, "readwrite"); const completion = transactionDone(transaction);
    try { for (const name of stores) transaction.objectStore(name).clear(); for (const category of defaultCategories()) transaction.objectStore(STORE.categories).put(category); await completion; } catch (error) { try { transaction.abort(); } catch { /* complete */ } throw new DatabaseError("Cancellazione locale non riuscita.", error); }
  }

  async exportData() {
    const stores = [STORE.positions, STORE.snapshots, STORE.snapshotItems, STORE.movements, STORE.plannedMovements, STORE.recurringPlannedMovements, STORE.categories, STORE.settings];
    const entries = await Promise.all(stores.map(async (store) => [store, await this.getAll(store)]));
    return Object.fromEntries(entries);
  }

  async replaceExportedData(data) {
    const stores = [STORE.positions, STORE.snapshots, STORE.snapshotItems, STORE.movements, STORE.plannedMovements, STORE.recurringPlannedMovements, STORE.categories, STORE.settings];
    let transaction;
    try { transaction = this.#db.transaction(stores, "readwrite"); } catch (error) { throw new DatabaseError("Ripristino locale non disponibile.", error); }
    const completion = transactionDone(transaction);
    try {
      for (const storeName of stores) transaction.objectStore(storeName).clear();
      for (const storeName of stores) for (const record of data[storeName] ?? []) transaction.objectStore(storeName).put(record);
      await completion;
    } catch (error) {
      try { transaction.abort(); } catch { /* already complete */ }
      throw error instanceof DatabaseError ? error : new DatabaseError("Ripristino locale non riuscito.", error);
    }
  }

  async materializeRecurringPlannedMovements({ month, now = new Date().toISOString(), createId }) {
    if (!/^\d{4}-\d{2}$/.test(month) || typeof createId !== "function") throw new TypeError("Mese o generatore identificatori non valido.");
    if (month !== todayCivilDate(new Date(now)).slice(0, 7)) return [];
    const names = [STORE.plannedMovements, STORE.recurringPlannedMovements];
    const transaction = this.#db.transaction(names, "readwrite");
    const completion = transactionDone(transaction);
    const created = [];
    try {
      const plannedStore = transaction.objectStore(STORE.plannedMovements);
      const templateStore = transaction.objectStore(STORE.recurringPlannedMovements);
      const request = templateStore.getAll();
      request.onsuccess = () => {
        try {
          for (const template of request.result) {
            if (!template.active || template.startsOn.slice(0, 7) > month) continue;
            const occurrenceKey = `${template.id}:${month}`;
            const lookup = plannedStore.index("by-occurrence").get(occurrenceKey);
            lookup.onsuccess = () => {
              if (lookup.result) return;
              const planned = plannedInstanceFromTemplate(template, month, { id: createId(), now, occurrenceKey });
              assertPlannedMovement(planned);
              plannedStore.add(planned);
              created.push(planned);
            };
            lookup.onerror = () => transaction.abort();
          }
        } catch { transaction.abort(); }
      };
      request.onerror = () => transaction.abort();
      await completion;
      return created;
    } catch (error) {
      try { transaction.abort(); } catch { /* complete */ }
      throw error instanceof DatabaseError ? error : new DatabaseError("Generazione movimenti previsti non riuscita.", error);
    }
  }

  async registerPlannedMovement({ plannedId, movementId, now = new Date().toISOString() }) {
    if (typeof plannedId !== "string" || !plannedId || typeof movementId !== "string" || !movementId) throw new TypeError("Identificatore movimento non valido.");
    const transaction = this.#db.transaction([STORE.plannedMovements, STORE.movements], "readwrite");
    const completion = transactionDone(transaction);
    try {
      const plannedStore = transaction.objectStore(STORE.plannedMovements);
      const movementStore = transaction.objectStore(STORE.movements);
      const request = plannedStore.get(plannedId);
      request.onsuccess = () => {
        try {
          const planned = request.result;
          if (!planned) throw new TypeError("Movimento previsto non trovato.");
          assertPlannedMovement(planned);
          const movement = { id: movementId, kind: planned.kind, amountCents: planned.amountCents, categoryId: planned.categoryId, date: planned.date, description: planned.description, createdAt: now, updatedAt: now };
          if (planned.kind === "expense") movement.expenseType = planned.expenseType;
          assertMovement(movement);
          const add = movementStore.add(movement);
          add.onsuccess = () => plannedStore.delete(plannedId);
          add.onerror = () => transaction.abort();
        } catch { transaction.abort(); }
      };
      request.onerror = () => transaction.abort();
      await completion;
    } catch (error) {
      try { transaction.abort(); } catch { /* complete */ }
      throw error instanceof DatabaseError ? error : new DatabaseError("Registrazione del movimento previsto non riuscita.", error);
    }
  }

  async #run(storeNames, mode, action) {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    let transaction;
    try { transaction = this.#db.transaction(names, mode); } catch (error) { throw new DatabaseError("Transazione locale non disponibile.", error); }
    const stores = names.map((name) => transaction.objectStore(name));
    const completion = transactionDone(transaction);
    const result = await action(Array.isArray(storeNames) ? stores : stores[0]);
    await completion;
    return result;
  }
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
