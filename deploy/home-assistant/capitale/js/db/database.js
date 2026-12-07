import { DB_NAME, DB_VERSION, STORE, FINANCIAL_STORES, PROTECTED_STORES, EXPORTED_STORES, SAFETY_COPY_KEY, PLANNED_BEFORE_KEY, createSchema, defaultCategories, upgradeSchema } from "./schema.js";
import { assertMovement, assertPlannedMovement, assertPosition } from "../domain/validation.js";
import { balanceAfterMovement, isAssistantAccount, matchesMovementCategory } from "../domain/account-movement-assistant.js";
import { plannedInstanceFromTemplate } from "../domain/movements.js";
import { isCivilDate, todayCivilDate } from "../domain/date.js";
import { isActiveMonth, monthlyWindow, planMonthlyConsolidation, summariesForConsolidation } from "../domain/monthly-consolidation.js";
import { latestSnapshotForDate, snapshotItemsFor } from "../domain/wealth.js";
import { recordSignature, storeSignatures } from "./protected-data.js";

const WEALTH_STORES = [STORE.positions, STORE.snapshots, STORE.snapshotItems];
const PLANNING_STORES = [STORE.plannedMovements, STORE.recurringPlannedMovements];
const DATED_STORES = {
  [STORE.movements]: "date",
  [STORE.plannedMovements]: "date",
  [STORE.snapshots]: "effectiveDate"
};
const CONSOLIDATION_STORES = [STORE.movements, STORE.snapshots, STORE.snapshotItems, STORE.plannedMovements, STORE.monthlySummaries, STORE.settings];
const WEBHOOK_STATE_KEY = "backup.webhook";
const WEBHOOK_KEY = "backup.webhook.key";
const EMPTY_WEBHOOK_STATE = Object.freeze({ revision: 0 });

export class DatabaseError extends Error {
  constructor(message, cause) { super(message, { cause }); this.name = "DatabaseError"; }
}
class RetentionError extends Error {}

export class CapitaleDatabase {
  #db;
  #now;
  #webhookListeners = new Set();

  static async open({ indexedDB = globalThis.indexedDB, databaseName = DB_NAME, now = () => new Date() } = {}) {
    if (!indexedDB) throw new DatabaseError("IndexedDB non è disponibile in questo browser.");
    const request = indexedDB.open(databaseName, DB_VERSION);
    request.onupgradeneeded = (event) => {
      if (event.oldVersion === 0) createSchema(request.result, request.transaction);
      else upgradeSchema(request.result, request.transaction, event.oldVersion);
    };
    const database = await requestToPromise(request, "Impossibile aprire il database locale.");
    database.onversionchange = () => database.close();
    return new CapitaleDatabase(database, now);
  }

  constructor(database, now = () => new Date()) { this.#db = database; this.#now = now; }
  close() { this.#db.close(); }

  async get(storeName, id) {
    return this.#run(storeName, "readonly", (store) => requestToPromise(store.get(id), "Lettura locale non riuscita."));
  }

  async getAll(storeName) {
    return this.#run(storeName, "readonly", (store) => requestToPromise(store.getAll(), "Lettura locale non riuscita."));
  }

  async put(storeName, value) {
    if (storeName === STORE.monthlySummaries) throw new TypeError("Il riepilogo consolidato è di sola lettura.");
    if (DATED_STORES[storeName] || storeName === STORE.snapshotItems) {
      await this.#editDatedRecord(storeName, value.id, value);
      return value.id;
    }
    if (PROTECTED_STORES.includes(storeName)) {
      await this.#writeProtected([storeName], ({ put, read, store }) => {
        if (storeName === STORE.recurringPlannedMovements) {
          read(store(storeName).get(value.id), (previous) => put(storeName, templateWithOccurrence(value, previous)));
        } else put(storeName, value);
      });
      return value.id;
    }
    return this.#run(storeName, "readwrite", (store) => requestToPromise(store.put(value), "Salvataggio locale non riuscito."));
  }

  async delete(storeName, id) {
    if (storeName === STORE.monthlySummaries) throw new TypeError("Il riepilogo consolidato è di sola lettura.");
    if (storeName === STORE.snapshots) return this.deleteWealthSnapshot(id);
    if (DATED_STORES[storeName] || storeName === STORE.snapshotItems) return this.#editDatedRecord(storeName, id);
    if (PROTECTED_STORES.includes(storeName)) {
      return this.#writeProtected([storeName], ({ remove }) => remove(storeName, id));
    }
    return this.#run(storeName, "readwrite", (store) => requestToPromise(store.delete(id), "Eliminazione locale non riuscita."));
  }

  async getAllByIndex(storeName, indexName, query = null) {
    return this.#run(storeName, "readonly", (store) => requestToPromise(store.index(indexName).getAll(query), "Lettura locale non riuscita."));
  }

  #writeDated(names, action) {
    return this.#writeProtected([...new Set([...names, STORE.monthlySummaries, STORE.settings])], (writer) => {
      const { read, store } = writer;
      const window = monthlyWindow(this.#now());
      const checkDate = (date, apply, { planned = false } = {}) => {
        if (!isCivilDate(date)) throw new TypeError("Data non valida.");
        const month = date.slice(0, 7);
        if (planned) {
          read(store(STORE.settings).get(PLANNED_BEFORE_KEY), (record) => {
            if (month < window.currentMonth || month < record?.value) {
              throw new RetentionError("I previsti dei mesi scaduti sono di sola lettura.");
            }
            read(store(STORE.monthlySummaries).getKey(month), (consolidated) => {
              if (consolidated) throw new RetentionError("Il mese è consolidato e di sola lettura.");
              apply();
            });
          });
          return;
        }
        read(store(STORE.monthlySummaries).getKey(month), (consolidated) => {
          if (consolidated || !isActiveMonth(month, window)) {
            throw new RetentionError("La data deve appartenere a un mese attivo e non consolidato.");
          }
          apply();
        });
      };
      return action({ ...writer, checkDate });
    });
  }

  #editDatedRecord(name, id, value) {
    if (value && name === STORE.movements) assertMovement(value);
    if (value && name === STORE.plannedMovements) assertPlannedMovement(value);
    const isItem = name === STORE.snapshotItems;
    const names = isItem ? [name, STORE.snapshots] : name === STORE.plannedMovements ? PLANNING_STORES : [name];
    return this.#writeDated(names, ({ store, read, put, remove, checkDate }) => {
      const check = (record, apply) => {
        if (!record) return apply();
        if (isItem) {
          return read(store(STORE.snapshots).get(record.snapshotId), (snapshot) => {
            if (!snapshot) throw new TypeError("Fotografia patrimoniale non trovata.");
            checkDate(snapshot.effectiveDate, apply);
          });
        }
        checkDate(record[DATED_STORES[name]], apply, { planned: name === STORE.plannedMovements });
      };
      read(store(name).get(id), (previous) => check(previous, () => {
        if (value) check(value, () => put(name, value));
        else if (previous) {
          if (name === STORE.plannedMovements) this.#rememberOccurrence({ store, read, put }, previous);
          remove(name, id);
        }
      }));
    });
  }

  async saveWealthSnapshot(options) {
    return this.#writeWealthSnapshot(options);
  }

  async deleteWealthPosition(options) {
    return this.#writeWealthSnapshot(options);
  }

  async updateWealthSnapshot(options) {
    return this.#writeWealthSnapshot({ ...options, replaceSnapshotId: options.snapshot.id, requireExisting: true });
  }

  async #writeWealthSnapshot({ positions = [], positionId, snapshot, snapshotItems, replaceSnapshotId = null, requireExisting = false }) {
    return this.#writeDated(WEALTH_STORES, (writer) => {
      writer.checkDate(snapshot.effectiveDate, () => {
        const save = () => {
          if (positionId !== undefined) writer.remove(STORE.positions, positionId);
          this.#queueWealthSnapshot(writer, { positions, snapshot, snapshotItems, replaceSnapshotId });
        };
        if (replaceSnapshotId === null) return save();
        if (replaceSnapshotId !== snapshot.id) throw new TypeError("Identificatore fotografia non coerente.");
        writer.read(writer.store(STORE.snapshots).get(replaceSnapshotId), (previous) => {
          if (!previous) {
            if (requireExisting) throw new TypeError("Fotografia patrimoniale non trovata.");
            return save();
          }
          writer.checkDate(previous.effectiveDate, save);
        });
      });
    });
  }

  #queueWealthSnapshot({ store, put, changed, read }, { positions, snapshot, snapshotItems, replaceSnapshotId }) {
    if (snapshotItems.some((item) => item.snapshotId !== snapshot.id)) throw new TypeError("Riga storica non coerente.");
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
    return this.#writeDailyPosition(expected.id, { now, createId, movementDate: movement.date }, (current) => {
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

  async #writeDailyPosition(id, { now, createId, movementDate }, update) {
    const effectiveDate = todayCivilDate(new Date(now));
    let result;
    await this.#writeDated(WEALTH_STORES, (writer) => {
      const { store, read, checkDate } = writer;
      const save = () => read(store(STORE.positions).getAll(), (positions) => {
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
      checkDate(effectiveDate, () => {
        if (movementDate) checkDate(movementDate, save);
        else save();
      });
    });
    return result;
  }

  async addAssistedMovement(movement) {
    assertMovement(movement);
    if (typeof movement.id !== "string" || !movement.id) throw new TypeError("Identificatore movimento non valido.");
    let categoryIsValid = false;
    await this.#writeDated([STORE.movements, STORE.categories], ({ store, read, changed, checkDate }) => {
      checkDate(movement.date, () => read(store(STORE.categories).get(movement.categoryId), (category) => {
        categoryIsValid = matchesMovementCategory(category, movement);
        if (!categoryIsValid) return;
        store(STORE.movements).add(movement);
        changed();
      }));
    });
    if (!categoryIsValid) throw new TypeError("Scegli una categoria attiva compatibile con il movimento.");
  }

  async deleteWealthSnapshot(snapshotId) {
    return this.#writeDated([STORE.snapshots, STORE.snapshotItems], (writer) => {
      const { store, read, checkDate, changed } = writer;
      read(store(STORE.snapshots).get(snapshotId), (snapshot) => {
        if (!snapshot) return;
        checkDate(snapshot.effectiveDate, () => {
          this.#removeSnapshot(writer, snapshotId);
          changed();
        });
      });
    });
  }

  #removeSnapshot({ store, read }, snapshotId) {
    store(STORE.snapshots).delete(snapshotId);
    const items = store(STORE.snapshotItems);
    read(items.index("by-snapshot").openKeyCursor(snapshotId), (cursor) => {
      if (!cursor) return;
      items.delete(cursor.primaryKey);
      cursor.continue();
    });
  }

  async consolidateMonthlyData({ safetyCopy } = {}) {
    let result = { changed: false, pending: false };
    await this.#writeProtected(CONSOLIDATION_STORES, (writer) => {
      const { store, read, changed } = writer;
      const window = monthlyWindow(this.#now());
      const settings = store(STORE.settings);
      read(settings.get(PLANNED_BEFORE_KEY), (previousCutoff) => {
        const plannedBefore = previousCutoff?.value > window.currentMonth ? previousCutoff.value : window.currentMonth;
        const before = (month) => IDBKeyRange.upperBound(`${month}-01`, true);
        readBatch(read, {
          movements: store(STORE.movements).index("by-date").getAll(before(window.firstActiveMonth)),
          snapshots: store(STORE.snapshots).index("by-effective-date").getAll(before(window.firstActiveMonth)),
          plannedMovements: store(STORE.plannedMovements).index("by-date").getAll(before(plannedBefore)),
          monthlySummaries: store(STORE.monthlySummaries).getAll(),
          requiredCopy: settings.get(SAFETY_COPY_KEY),
          webhookState: store(STORE.security).get(WEBHOOK_STATE_KEY)
        }, ({ requiredCopy, webhookState, ...data }) => {
          const plan = planMonthlyConsolidation(data, window, plannedBefore);
          if (requiredCopy && plan.deletesData) {
            if (!safetyCopy) { result = { changed: false, pending: true }; return; }
            if (safetyCopy.id !== requiredCopy.value || safetyCopy.revision !== (webhookState?.value.revision ?? 0)) {
              throw new RetentionError("L’archivio è cambiato. Esporta una nuova copia completa prima di confermare.");
            }
            settings.delete(SAFETY_COPY_KEY);
          }
          const summaries = summariesForConsolidation(plan);
          if (!summaries.length && !plan.deletesData) return;
          for (const summary of summaries) store(STORE.monthlySummaries).add(summary);
          for (const movement of plan.expiredMovements) store(STORE.movements).delete(movement.id);
          for (const snapshot of plan.expiredSnapshots) this.#removeSnapshot(writer, snapshot.id);
          for (const planned of plan.expiredPlanned) store(STORE.plannedMovements).delete(planned.id);
          if (plan.expiredPlanned.length) settings.put({ key: PLANNED_BEFORE_KEY, value: plannedBefore });
          result = { changed: true, pending: false };
          changed("consolidation");
        });
      });
    });
    return result;
  }

  async clearAllFinancialData() {
    return this.#writeProtected([...FINANCIAL_STORES, STORE.settings], ({ store, changed, read }) => {
      store(STORE.settings).delete(SAFETY_COPY_KEY);
      store(STORE.settings).delete(PLANNED_BEFORE_KEY);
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

  async replaceExportedData(data, { needsSafetyCopy = false, originalFileKept = false } = {}) {
    return this.#writeProtected(EXPORTED_STORES, ({ store, changed }) => {
      for (const name of EXPORTED_STORES) store(name).clear();
      for (const name of EXPORTED_STORES) {
        const archive = store(name);
        for (const record of data[name] ?? []) {
          if (name === STORE.settings && record.key === SAFETY_COPY_KEY) continue;
          archive.put(record);
        }
      }
      if (needsSafetyCopy && !originalFileKept) {
        store(STORE.settings).put({ key: SAFETY_COPY_KEY, value: crypto.randomUUID() });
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
      if (callbackError instanceof RetentionError) throw callbackError;
      if (!callbackError && error instanceof DatabaseError) throw error;
      throw new DatabaseError("Scrittura dei dati locali non riuscita.", callbackError ?? error);
    }
  }

  async saveRecurringPlannedMovement(template, { month, now = new Date().toISOString(), createId }) {
    if (month !== monthlyWindow(this.#now()).currentMonth || typeof createId !== "function") {
      throw new TypeError("Mese o generatore identificatori non valido.");
    }
    return this.#writeProtected([...PLANNING_STORES, STORE.settings, STORE.monthlySummaries], (writer) => {
      const { store, read, put } = writer;
      read(store(STORE.recurringPlannedMovements).get(template.id), (previous) => {
        const next = templateWithOccurrence(template, previous);
        put(STORE.recurringPlannedMovements, next);
        this.#materializeTemplates(writer, [next], { month, now, createId }, []);
      });
    });
  }

  async materializeRecurringPlannedMovements({ month, now = new Date().toISOString(), createId }) {
    if (!/^\d{4}-\d{2}$/.test(month) || typeof createId !== "function") throw new TypeError("Mese o generatore identificatori non valido.");
    if (month !== monthlyWindow(this.#now()).currentMonth) return [];
    return this.#writeProtected([...PLANNING_STORES, STORE.settings, STORE.monthlySummaries], (writer) => {
      const { store, read } = writer;
      const created = [];
      read(store(STORE.recurringPlannedMovements).getAll(), (templates) => {
        this.#materializeTemplates(writer, templates, { month, now, createId }, created);
      });
      return created;
    });
  }

  #materializeTemplates({ store, read, changed }, templates, { month, now, createId }, created) {
    const plannedStore = store(STORE.plannedMovements);
    readBatch(read, {
      cutoff: store(STORE.settings).get(PLANNED_BEFORE_KEY),
      consolidated: store(STORE.monthlySummaries).getKey(month)
    }, ({ cutoff, consolidated }) => {
      if (consolidated || month < cutoff?.value) return;
      for (const template of templates) {
        if (!template.active || template.startsOn.slice(0, 7) > month || month <= template.lastGeneratedMonth) continue;
        const occurrenceKey = `${template.id}:${month}`;
        read(plannedStore.index("by-occurrence").getKey(occurrenceKey), (existing) => {
          if (existing) return;
          const planned = plannedInstanceFromTemplate(template, month, { id: createId(), now, occurrenceKey });
          assertPlannedMovement(planned);
          plannedStore.add(planned);
          store(STORE.recurringPlannedMovements).put({ ...template, lastGeneratedMonth: month });
          created.push(planned);
          changed();
        });
      }
    });
  }

  #rememberOccurrence({ store, read, put }, { recurringTemplateId, recurrenceMonth }) {
    if (!recurringTemplateId) return;
    read(store(STORE.recurringPlannedMovements).get(recurringTemplateId), (template) => {
      if (template && (!template.lastGeneratedMonth || template.lastGeneratedMonth < recurrenceMonth)) {
        put(STORE.recurringPlannedMovements, { ...template, lastGeneratedMonth: recurrenceMonth });
      }
    });
  }

  async registerPlannedMovement({ plannedId, movementId, now = new Date().toISOString() }) {
    if (typeof plannedId !== "string" || !plannedId || typeof movementId !== "string" || !movementId) throw new TypeError("Identificatore movimento non valido.");
    let movement;
    await this.#writeDated([...PLANNING_STORES, STORE.movements], (writer) => {
      const { store, read, changed, checkDate } = writer;
      const plannedStore = store(STORE.plannedMovements);
      read(plannedStore.get(plannedId), (planned) => {
        if (!planned) throw new TypeError("Movimento previsto non trovato.");
        assertPlannedMovement(planned);
        movement = { id: movementId, kind: planned.kind, amountCents: planned.amountCents, categoryId: planned.categoryId, date: planned.date, description: planned.description, createdAt: now, updatedAt: now };
        if (planned.kind === "expense") movement.expenseType = planned.expenseType;
        assertMovement(movement);
        checkDate(planned.date, () => checkDate(movement.date, () => {
          store(STORE.movements).add(movement);
          plannedStore.delete(plannedId);
          this.#rememberOccurrence(writer, planned);
          changed();
        }), { planned: true });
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

function templateWithOccurrence(template, previous) {
  return previous?.lastGeneratedMonth ? { ...template, lastGeneratedMonth: previous.lastGeneratedMonth } : template;
}

function readBatch(read, requests, apply) {
  const results = {};
  let pending = Object.keys(requests).length;
  for (const [name, request] of Object.entries(requests)) {
    read(request, (result) => {
      results[name] = result;
      if (--pending === 0) apply(results);
    });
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
