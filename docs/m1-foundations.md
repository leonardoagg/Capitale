# M1 — Fondamenta tecniche

## Decisioni implementative

- Applicazione statica HTML/CSS/JavaScript a moduli ES: nessun framework e nessuna dipendenza runtime.
- IndexedDB `capitale`, schema `3`; i record finanziari restano separati in `positions`, `snapshots`, `snapshotItems`, `movements`, `plannedMovements` modelli ricorrenti e `monthlySummaries`. La versione dell'app (`package.json`), quella dello schema (`DB_SCHEMA_VERSION`) e quella del backup (`BACKUP_FORMAT_VERSION`) sono indipendenti.
- Le categorie predefinite vengono inizializzate solo nello schema e non sono dati finanziari dimostrativi.
- Gli importi sono centesimi interi; le date civili sono stringhe `YYYY-MM-DD`. Il database non usa `localStorage` come fallback.
- Il service worker usa una cache versionata limitata allo stesso origin e non effettua caching di richieste esterne.

## Migrazioni

La migrazione iniziale crea lo schema 1 e quella alla versione 2 aggiunge gli archivi dei previsti. Lo schema 3 aggiunge `monthlySummaries` e segnala gli archivi storici che richiedono una copia confermata, conservando tutti i record. Vedi [Consolidamento mensile](monthly-data-consolidation.md). Le migrazioni future devono incrementare `DB_SCHEMA_VERSION`, aggiungere uno specifico ramo versionato senza eliminare store o record e aggiungere il relativo test prima dell'uso reale. Le fixture sintetiche immutabili in `tests/fixtures/backups/` rappresentano ogni formato backup storico (JSON e cifrato) e non vanno riscritte quando evolve il formato.

## Verifiche effettive

- Test automatici Node: parsing/formattazione degli importi, date civili, validazione, inizializzazione IndexedDB, categorie, CRUD, migrazione, movimenti previsti, backup, PIN e persistenza dello storage.
- Browser desktop locale: shell vuota visualizzata su `http://127.0.0.1:4173/`, senza errori console osservati.

## Verifiche pendenti

- Prima installazione e offline dopo il completamento della cache in un browser con service worker verificabile.
- Installazione, persistenza, richiesta di storage persistente e offline su Safari/iPhone reale (M7).
