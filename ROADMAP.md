# Capitale — Roadmap di sviluppo V1.0

**Stato corrente:** sviluppo in corso. Consolidamento mensile M4C verificato in ambiente automatico, Chromium e WebKit. Restano le verifiche trasversali e il collaudo su iPhone prima di una release quotidiana.

Leggere `AGENTS.md` e `SPECIFICATIONS.md` prima di ogni sessione. Lavorare in ordine, con incrementi utilizzabili e testabili. Le milestone non sono una richiesta di creare funzionalità ulteriori. Aggiornare le checkbox con evidenza dei test effettivamente eseguiti; distinguere test automatizzati, browser desktop e verifiche su iPhone reale.

## M1 — Fondamenta tecniche

**Obiettivo:** repository ordinata, architettura minima, shell PWA e persistenza affidabile.

- [x] Ispezionare repository, README, branch e modifiche esistenti; non sovrascrivere il lavoro dell'utente. — 2026-11-27: `main` pulito, remoto `origin` verificato; commit documentazione creato separatamente.
- [x] Definire struttura moduli, comandi di avvio/test e convenzioni; aggiornare README. — Struttura ES modules e comandi locali documentati.
- [x] Creare HTML/CSS/JS base, manifest, icone, service worker e risorse locali. — Shell PWA senza dipendenze runtime o CDN.
- [x] Implementare IndexedDB versionato, store, indici, transazioni, migrazioni e gestione errori. — Schema 1 e migrazione iniziale documentati in `docs/m1-foundations.md`.
- [x] Implementare funzioni condivise per denaro in centesimi, date civili, validazione e formattazione italiana.
- [x] Predisporre categorie iniziali senza dati finanziari dimostrativi.
- [x] Testare apertura DB, CRUD di base, reload, migrazione, dati invalidi e calcoli monetari. — `npm test`: 5 test superati il 2026-11-27; migrazione verificata dal database vuoto a schema 1.
- [ ] Verificare installabilità tecnica, caricamento da sottopercorso e prima apertura offline dopo cache completata in ambiente di test. — Sottopercorso statico Home Assistant verificato in browser desktop il 2026-11-29; installazione e offline restano da collaudare su iPhone.

**Gate:** app vuota utilizzabile, database persistente in ambiente di test, test fondamentali superati, nessuna dipendenza runtime da rete. Collaudo iPhone finale in M7.

## M2 — Interfaccia e navigazione

**Obiettivo:** app coerente con lo stile Dark finanziario e utilizzabile su schermi iPhone.

- [x] Implementare design token, tipografia, card, pulsanti, moduli, icone e stati vuoti/errori. — Dark finanziario, controlli tattili e stati espliciti.
- [x] Navigazione Home / Patrimonio / Movimenti / Analisi, Impostazioni da tutte e quattro le sezioni e ritorno alla pagina di origine. — Verifica in Chrome e WebKit il 2026-12-16.
- [x] Predisporre layout dei cinque contesti senza mostrare dati fittizi in produzione.
- [x] Gestire safe area, scroll, tastiera, contrasto, focus, reduced-motion e target tattili. — Verifica su Safari/iPhone reale pendente.
- [x] Verificare layout su viewport mobile rappresentative e desktop. — 2026-12-02: cinque schermate controllate a 320, 390 e 1280 px senza overflow orizzontale. Ridisegnate anche Patrimonio, Movimenti, Analisi e Impostazioni. Percorsi provati in `docs/m2-interface.md`.

- [x] Mostrare la versione dell’app in fondo alle Impostazioni anche offline. — 2026-12-07: verificata in Chromium a 320, 390 e 1280 px e in WebKit a 390 px. In Chromium verificati anche l’aggiornamento della cache da v65 a v66, la conservazione di un dato sintetico e la versione della demo offline. Collaudo su iPhone reale pendente.

**Gate:** tutte le schermate raggiungibili, navigazione coerente, niente overflow orizzontale o controlli essenziali coperti. Nessun pulsante presentato come funzionante quando non lo è ancora.

## M3 — Patrimonio e investimenti

**Obiettivo:** aggiornare più posizioni in pochi passaggi, mantenere lo storico e calcolare correttamente valori e plus/minusvalenze.

- [x] Creazione/modifica/archiviazione di conti correnti, conti deposito, ETF, obbligazioni e contanti. — Inserimento, modifica in pannello dedicato, archiviazione e cancellazione; l'archivio non contribuisce ai totali correnti.
- [x] Gruppi e schede singoli strumenti; campi specifici e facoltativi. — Posizioni raggruppate per tipo, scheda dettaglio e campi informativi validati il 2026-11-29.
- [x] Aggiornamento massivo, totale in anteprima, conferma e snapshot atomico completo. — Valori precompilati, anteprima totale e sostituzione atomica della fotografia del giorno.
- [x] Storico, correzione/eliminazione snapshot e conservazione dati delle posizioni archiviate. — Storico consultabile; correzione atomica e rimozione esplicita documentate e coperte da test automatici il 2026-11-29.
- [x] Calcoli: totale, liquidità disponibile/vincolata, investimenti, capitale, plus/minusvalenza e percentuale semplice. — Calcoli in centesimi e percentuale assente quando il capitale è nullo.
- [x] Test: somme, valori nulli/negativi dove ammessi, capitale zero, vendite parziali tramite aggiornamento manuale del costo, archiviazione, più snapshot nella stessa data, correzione/eliminazione ultimo snapshot, rollback su errore. — 31 test automatici superati il 2026-11-29, inclusa verifica di rollback IndexedDB.

**Gate:** gli esempi patrimoniali coincidono, le fotografie precedenti richiedono correzione esplicita, il totale corrente è coerente fra schermate e un movimento aggiuntivo richiede conferma tramite M4A.

## M4 — Movimenti mensili

**Obiettivo:** inserimento manuale rapido di entrate/uscite, consultazione mese per mese.

- [x] Modulo Nuovo movimento: tipo, importo, tipologia spesa, categoria, data, descrizione facoltativa. — La data iniziale appartiene sempre al mese selezionato, così il record appena salvato aggiorna l'elenco e i KPI in vista.
- [x] Elenco con filtri, modifica ed eliminazione; prevenzione doppio invio. — Consultazione per mese, modifica in pannello dedicato, conferma prima della cancellazione e pulsante disabilitato durante il salvataggio.
- [x] Categorie personalizzabili, archiviazione senza perdere lo storico.
- [x] Selettore mese, totali registrati, bilancio, ripartizione fisse/variabili/straordinarie.
- [x] Test: confini mese/anno, date locali, modifica importo/data, eliminazione, categorie archiviate, mesi vuoti, importi non validi e indipendenza dal patrimonio. — 34 test automatici superati il 2026-11-29.

**Gate:** gli esempi di movimenti delle specifiche coincidono. Un aggiornamento del saldo a partire da un nuovo movimento richiede la conferma separata di M4A.

## M4P — Movimenti previsti

**Obiettivo:** rendere disponibili previsioni mensili esplicite senza mescolarle ai movimenti registrati o al patrimonio.

- [x] Migrare IndexedDB in modo non distruttivo con store e indici per istanze previste e modelli ricorrenti; aggiornare backup, restore, demo e CSV secondo la semantica definita. — Schema 2, backup v2 compatibile con v1 e demo separata aggiornati.
- [x] Implementare dominio: validazione condivisa, totali previsti, netto previsto, giorno finale del mese e generazione idempotente limitata al mese corrente.
- [x] Aggiungere nella schermata Movimenti le schede Registrati/Previsti, CRUD delle istanze, totali previsti e conversione atomica «Registra».
- [x] Aggiungere il KPI «Bilancio previsto del mese» = bilancio registrato + netto previsto, in una scheda arancione distinta dai totali registrati. — Calcolo in centesimi, test di confine mensile e presentazione separata verificati il 2026-12-01.
- [x] Aggiungere Impostazioni → Movimenti previsti ricorrenti: CRUD modelli, attivazione/disattivazione e azione rapida dall'istanza.
- [x] Mostrare in Home, in arancione, Patrimonio previsto a fine mese = patrimonio totale + netto previsto, senza includere movimenti registrati.
- [x] Testare una tantum, ricorrenze 29–31, creazione nel mese corrente, assenza di futuro/backfill, idempotenza, conversione, indipendenza, migrazione e backup/restore. — 46 test automatici superati il 2026-11-30; demo browser desktop verificata.

**Gate:** istanze previste e movimenti registrati restano distinti; una conversione è atomica; nessuna previsione altera il patrimonio; nessun mese futuro è precompilato.

## M4A — Inserimento assistito tra conti e movimenti

- [x] Proporre la registrazione di una variazione del saldo da una modifica singola di conto corrente o contanti e proporre un nuovo saldo da un movimento effettivo, inclusa la conversione esplicita di un previsto.
- [x] Verificare esclusioni, rifiuto, annullamento, riconferma in caso di saldo aggiornato, completezza della fotografia odierna e indipendenza delle modifiche successive.
- [x] Persistenza della preferenza, compatibilità dei backup storici, rollback e revisioni webhook verificati con `npm test`: 113 superati, 0 falliti, il 2026-12-05.
- [x] Verificare interfaccia e bundle. Chrome a 320, 390 e 1280 px e WebKit a 390 px. Chrome ha coperto anche importi oscurati, PIN, salvataggi offline, demo separata e aggiornamento v63 → v64 con dati esistenti.
- [ ] Ripetere i due flussi in Safari e nella PWA standalone su iPhone reale, inclusi tastiera, safe area, blocco PIN e riapertura offline. La procedura è nella [nota di collaudo](docs/account-movement-assistant.md).

## M4C — Consolidamento mensile

- [x] Aggiungere lo schema IndexedDB 3 senza cancellare i dati durante la migrazione. Verificare la migrazione diretta da v1 e v2 e il passaggio dalla cache v64 alla v65 con la PWA aperta in due schede Chromium.
- [x] Conservare i tre mesi attivi, creare i riepiloghi e ridurre le fotografie storiche in un’unica transazione. Verificare il blocco dei mesi chiusi, il rollback, la concorrenza, il cambio di mese e l’assenza di revisioni senza modifiche.
- [x] Rimuovere i previsti scaduti e conservare i modelli ricorrenti. Verificare la generazione corrente, l’assenza di duplicati e il comportamento dopo un arretramento dell’orologio.
- [x] Verificare copia preliminare, conferma effettiva, ripristino JSON e cifrato v1–v3 e uso del file originale come copia. Verificare il backup automatico e il ritentativo con endpoint simulato.
- [x] Verificare i flussi in Chromium a 320, 390 e 1280 px e in WebKit a 390 px. Verificare la riapertura offline in Chromium e dalla cache con server irraggiungibile in WebKit.
- [x] Rieseguire l’intera suite dopo l’allineamento del bundle statico. — `npm test`: 130 test superati, di cui 17 aggiunti al progetto. Il sottoinsieme del consolidamento passa anche con `TZ=America/Los_Angeles`.
- [ ] Collaudare l’aggiornamento della PWA installata, il salvataggio in File o iCloud Drive, la modalità aereo e il ripristino su iPhone reale secondo [la procedura di collaudo](docs/monthly-data-consolidation.md).

## M5 — Home e Analisi

**Obiettivo:** dare visione immediata del patrimonio e dei flussi registrati, senza mescolare i calcoli.

- [x] Home con patrimonio, variazione, grafico storico, liquidità/investimenti, ultimo aggiornamento, riepilogo mensile e azione rapida. — Variazione e grafico derivano soltanto da fotografie reali; grafico verificato in browser desktop il 2026-11-29.
- [x] Realizzare cinque grafici SVG locali senza Chart.js: andamento e distribuzione patrimonio, andamento investimenti, bilancio mensile e suddivisione spese. — Nessuna dipendenza runtime aggiunta; grafici basati esclusivamente su dati locali effettivi.
- [ ] Completare e collaudare l'interazione dei grafici: filtri, legende, eventuali tooltip tattili, date effettive e stati senza dati.
- [ ] Verificare coerenza tra calcoli e viste; evitare grafici ingannevoli per saldi negativi, un solo snapshot e totali zero.
- [x] Implementare oscuramento importi su tutte le viste, inclusi grafici e tooltip. — Il Bilancio mensile nasconde anche asse, colonne e tooltip in modalità riservata.
- [ ] Testare aggiornamento dei grafici dopo modifiche, filtri, archiviazione, cambio mese e reload.

- [x] Bilancio mensile in grafico con cifre complete e tabella per mese o anno, filtri condivisi, totale e oscuramento. — 2026-12-16, verifiche automatiche e in browser con dati sintetici. Chrome a 320, 390 e 1280 px e WebKit a 320 e 390 px, inclusi i pannelli di modifica dei punti M3, M4 e M4P. Riapertura offline in Chrome a 390 px. [Procedura da ripetere su iPhone](docs/m2-interface.md#prova-da-ripetere-su-iphone).

Il Bilancio mensile è stato verificato il 2026-12-02 con `node --test` e Chrome a 320, 390 e 1280 px. La prova copre filtro annuale e pluriennale, cambio anno, tooltip al tocco, oscuramento, stato vuoto e riapertura offline della demo dal bundle statico. Per il collaudo su iPhone reale, aprire la demo via HTTPS, provare il filtro annuale e «Ultimi 2 anni», scorrere tra dicembre e gennaio e ripetere il cambio filtro dopo la riapertura offline.

La revisione dei filtri del 2026-12-02 è verificata con `node --test` e Chrome a 320, 390 e 1280 px. La prova copre la label della Home, i filtri indipendenti del patrimonio e degli investimenti, le finestre mobili del Bilancio mensile e la scelta dell’anno conservata in sessione. Nel bundle `/local/capitale/` sono stati verificati l’aggiornamento della cache dalla v60 alla v62, la conservazione dei movimenti di prova e il cambio filtro offline. Su iPhone reale, ripetere le verifiche di layout, selezione e riapertura offline dalla demo HTTPS.

**Gate:** la Home e le Analisi si aggiornano dopo ogni commit, non inventano dati o rendimenti, e i grafici funzionano senza CDN/rete.

## M6 — Backup, ripristino e sicurezza

**Obiettivo:** dati trasferibili e recuperabili, con una destinazione esterna facoltativa configurata dall’utente.

- [x] Backup JSON completo, versionato, senza segreti; nome file con data. — Formato versionato senza segreti; nome file locale con data e ora implementato il 2026-11-29.
- [x] Backup cifrato facoltativo con Web Crypto, AES-256-GCM e derivazione PBKDF2, formati documentati.
- [ ] Esportazione tramite condivisione/file o fallback download; messaggi coerenti con l'esito osservabile.
- [x] Ripristino con validazione, anteprima, conferma, sostituzione atomica e rollback.
- [x] Export CSV per movimenti e patrimonio/storico, escaping e mitigazione formule.
- [x] Stato backup e avviso interno a 30 giorni, nessuna notifica push.
- [x] PIN facoltativo, sblocco e blocco di sessione, gestione PIN dimenticato; limitazioni documentate.
- [x] Verifica e richiesta della persistenza dello storage con stato esplicito in Impostazioni; fallback per Safari/iOS, contesti non HTTPS ed errori. — Test automatici degli esiti supportati, negati, non sicuri e in errore eseguiti il 2026-11-30; la persistenza non sostituisce il backup.
- [x] Cancellazione dati con doppia conferma e offerta backup. — Flusso verificato in browser desktop con dati demo il 2026-11-29, senza eseguire la cancellazione.
- [x] Test round-trip standard/cifrato, password errata, file alterato, formato/versione non supportati, riferimenti invalidi, restore interrotto, export CSV, PIN e assenza di segreti nel backup. — Fixture storiche sintetiche JSON e cifrate dei formati v1/v2, ripristino integrale, calcoli invariati, migrazione diretta IndexedDB v1→v2 e rollback da errore di scrittura sono verificati da 58 test automatici il 2026-12-01; ripristino non valido verificato senza alterare i dati esistenti.

- [x] Implementare il [backup automatico tramite webhook](docs/automatic-webhook-backup.md) con invio cifrato, revisione persistente, conferme e ritentativi. — `node --test`: 87 test superati, inclusi invio simulato, retrocompatibilità e rollback. Chrome a 320, 390 e 1280 px: configurazione, conferme, POST cifrato, CORS e redirect simulati, riapertura offline, ritorno online e demo senza invii.
- [ ] Collaudare su iPhone reale il backup automatico tramite webhook, inclusi riapertura offline, ritorno online, disponibilità della chiave e ripristino da una copia ricevuta in ambiente di prova.

**Gate:** backup e ripristino ricostruiscono esattamente dati e totali in ambiente di test; un errore non cancella o altera il database corrente; nessun PIN/password esportato.

## M7 — Collaudo integrato

**Obiettivo:** dimostrare la correttezza e la reale utilizzabilità della PWA. Eseguire i test su dati sintetici, mai sul database personale dell'utente.

- [x] Eseguire suite unit/integration e controlli end-to-end disponibili; registrare comandi, ambiente e risultati. — `node --test`: 51 test automatici superati il 2026-11-30; smoke test desktop della demo eseguito.
- [x] Ripetere i test finanziari riportati in `SPECIFICATIONS.md` e verificare indipendenza dei due sistemi. — Test di accettazione sintetico superato il 2026-11-29.
- [ ] Verificare richieste di rete su iPhone: invii cifrati alla destinazione configurata e confermata, modalità demo isolata e risorse runtime locali.
- [x] Verificare aggiornamento di una versione dell'app con dati esistenti e migrazione DB non distruttiva. — Test automatico della fixture IndexedDB schema 1 completa migrata direttamente a schema 2 il 2026-12-01; resta il collaudo dell'aggiornamento su Safari/iPhone reale.
- [ ] Verificare stati di storage non disponibile, errore quota, caching fallito, restore fallito e file annullato.
- [ ] Verificare su Safari/iPhone reale tramite URL HTTPS di test (può richiedere una preview GitHub Pages prima del rilascio pubblico definitivo; solo su richiesta/autorizzazione).

### Checklist manuale iPhone (da eseguire e registrare realmente)

| Verifica | Esito iniziale |
|---|---|
| Aprire URL HTTPS in Safari e aggiungere Capitale alla schermata Home | Da testare |
| Avviare dalla propria icona in modalità standalone e verificare safe area | Da testare |
| Creare posizioni e movimenti sintetici; chiudere/riaprire la PWA e verificare persistenza | Da testare |
| Dopo cache pronta, attivare modalità aereo; consultare, modificare, salvare e riaprire | Da testare |
| Tornare online, aggiornare l'app mantenendo dati e storico e verificare la nuova versione in fondo alle Impostazioni | Da testare |
| Salvare backup standard e cifrato in File/iCloud Drive; controllare presenza effettiva | Da testare |
| Ripristinare su istanza vuota o dispositivo di test; confrontare record e totali | Da testare |
| Provare file corrotto/password errata senza perdita dei dati di test | Da testare |
| Esportare CSV e aprirlo in Numbers/Excel | Da testare |
| Attivare PIN, chiudere/riaprire, verificare blocco e oscuramento importi | Da testare |
| Controllare inserimento rapido, tastiera decimale, scroll, grafici e lettura dei numeri | Da testare |

**Gate:** nessun difetto bloccante nei flussi principali e nessuna perdita dati nei test. Se l'agente non ha un iPhone reale, segnare test su dispositivo come pendenti e fornire questa checklist all'utente. Una simulazione non sostituisce la verifica reale. Eventuali test distruttivi solo su database di prova.

## M8 — Pubblicazione GitHub Pages e installazione

**Obiettivo:** distribuire Capitale senza App Store e consegnare istruzioni riproducibili.

- [ ] Verificare che il codice destinato alla pubblicazione non contenga dati reali, backup o segreti.
- [ ] Verificare asset inclusi, licenze delle dipendenze, manifest, scope/cache, HTTPS e path del project site.
- [ ] Preparare README definitivo: setup, test, deploy, installazione su iPhone, primo avvio online, backup, ripristino, aggiornamenti, limiti dello storage e del PIN.
- [ ] Configurare Pages dalla sorgente appropriata (branch/cartella o workflow secondo struttura adottata), solo con autorizzazione dell'utente.
- [ ] Verificare URL effettivo `https://<username>.github.io/capitale/` o quello configurato; non inventare username o link di deploy.
- [ ] Eseguire smoke test online/offline della release e completare eventuale checklist iPhone residua.
- [ ] Documentare versione effettivamente distribuita e limitazioni. La versione iniziale del sorgente è registrata nel [changelog](CHANGELOG.md). I tag del sorgente seguono la [procedura di versionamento](README.md#versionamento).

**Gate finale:** release staticamente distribuibile; app installabile e utilizzabile su iPhone; dati locali; backup e recupero collaudati; nessun costo ricorrente previsto. Se una verifica resta pendente, non dichiarare completato il gate.

## Registro sintetico di avanzamento

| Milestone | Stato corrente | Evidenze / note |
|---|---|---|
| M1 Fondamenta | In corso | Fondamenta e test unitari completati; resta la verifica offline/installazione con service worker e su iPhone. |
| M2 Interfaccia | In corso | Navigazione e shell visiva implementate; viewport mobili e desktop verificate. Resta il collaudo iPhone. |
| M3 Patrimonio | Completata in ambiente automatico | Inserimento, modifica, archiviazione, aggiornamento massivo, storico, schede dettaglio e casi limite testati. Restano i collaudi browser/iPhone trasversali di M7. |
| M4 Movimenti | Completata in ambiente automatico | Inserimento, modifica, eliminazione, selettore mese, categorie personalizzate e test di confine completati. Restano i collaudi browser/iPhone trasversali di M7. |
| M4P Movimenti previsti | Completata in ambiente automatico e browser desktop | Schema 2, flussi locali, ricorrenze non precompilate, backup/CSV, demo e 46 test automatici verificati il 2026-11-30. Restano il collaudo Safari/iPhone trasversale di M7. |
| M4A Inserimento assistito | Verificata in ambiente automatico e in browser | Conferme indipendenti, snapshot atomico, preferenza, backup compatibili e bundle allineato. Collaudo su iPhone reale pendente. |
| M4C Consolidamento mensile | Verificato in ambiente automatico e in browser | Schema 3, backup v3, prima copia confermata, controlli al cambio di mese e consultazione storica. Collaudo su iPhone reale pendente. |
| M5 Home e Analisi | In corso | Sostituito il confronto tra entrate e uscite con il Bilancio mensile, dotato di filtro autonomo e riepiloghi. Restano il collaudo complessivo dei grafici e la verifica su iPhone reale. |
| M6 Backup e sicurezza | In corso | Backup JSON/cifrato, restore validato, fixture storiche v1/v2, CI, CSV, promemoria, PIN, protezione dello storage e pulizia locale con doppia conferma implementati e testati. Restano da verificare esportazione/condivisione con esito osservabile e i collaudi browser/iPhone trasversali di M7. |
| M7 Collaudo | Da iniziare | |
| M8 Pubblicazione | Da iniziare | |

## Primo prompt consigliato per Codex

> Leggi AGENTS.md, SPECIFICATIONS.md e ROADMAP.md nella root. Ispeziona la repository esistente e inizia concretamente M1 — Fondamenta tecniche, rispettando tutti i vincoli. Non limitarti a descrivere un piano. Implementa e testa ciò che è possibile verificare, aggiorna ROADMAP.md con i risultati reali e riportami modifiche, comandi, test, limiti e prossimi passi. Non pubblicare né modificare dati o impostazioni remote senza mia autorizzazione. Non introdurre funzionalità fuori perimetro.

Dopo M1, proseguire con le milestone successive, usando i documenti e lo stato della repository come contesto persistente.
