# Capitale

**Il tuo patrimonio. Le tue spese. Il tuo controllo.**

Capitale è una PWA locale per la gestione personale di patrimonio e movimenti mensili, progettata soprattutto per iPhone. Non richiede account, backend, collegamenti bancari o servizi a pagamento: IndexedDB nel browser resta la fonte primaria dei dati finanziari. L’invio di copie cifrate richiede l’attivazione del backup automatico e una destinazione scelta dall’utente.

> Stato: sviluppo in corso. Le funzioni principali sono implementate e testate in ambiente automatico; installazione, offline, aggiornamento e recupero backup su iPhone reale restano da collaudare. Non è ancora configurata una pubblicazione GitHub Pages verificata.

## Funzionalità disponibili

### Patrimonio

- Conti correnti, conti deposito liberi o vincolati, ETF, obbligazioni e contanti.
- Aggiornamento manuale con fotografie atomiche dello storico.
- Correzione ed eliminazione delle fotografie dei mesi attivi, archiviazione delle posizioni e dettagli degli investimenti.
- Totali di liquidità, investimenti, capitale investito e plus/minusvalenza non realizzata.

### Movimenti

- Entrate e uscite registrate manualmente, con categorie personalizzabili e tre tipologie di spesa.
- Riepiloghi mensili separati dal patrimonio.
- Movimenti previsti una tantum e ricorrenti, sempre distinti dai registrati.
- Conversione atomica di un previsto corrente in movimento registrato.
- Consolidamento mensile. Il dettaglio resta nei tre mesi attivi. I mesi precedenti conservano totali e fino a due fotografie. I previsti scaduti vengono eliminati.
- Inserimento assistito tra conti correnti o contanti e movimenti effettivi, attivo di default e disattivabile in **Impostazioni → Movimenti**.

### Home e analisi

- Panoramica di patrimonio, liquidità, investimenti e movimenti del mese.
- Patrimonio previsto a fine mese, calcolato esclusivamente dal netto dei movimenti previsti.
- Cinque grafici SVG locali: andamento e distribuzione patrimonio, andamento investimenti, bilancio mensile e suddivisione delle spese.
- In **Analisi → Movimenti** scegli **Grafico** o **Tabella**. La tabella mostra il totale e il dettaglio per mese fino a 12 mesi, per anno oltre i 12 mesi. Un trattino indica un periodo privo di registrazioni.
- L’ingranaggio rimane visibile durante lo scorrimento nelle quattro sezioni. Per modificare un conto o un movimento usa il pannello dedicato. Le azioni per archiviare o cancellare una posizione si trovano in **Altre azioni**.
- Nessuna dipendenza runtime da Chart.js, CDN o font remoti.

### Privacy, backup e sicurezza

- Database IndexedDB locale, PIN facoltativo per bloccare l'interfaccia e oscuramento visivo degli importi.
- Backup JSON completo e backup cifrato con Web Crypto; ripristino validato e atomico.
- [Backup automatico tramite webhook](docs/automatic-webhook-backup.md), facoltativo e configurabile per installazione in **Impostazioni → Backup e ripristino → Backup automatico**.
- Esportazione CSV di movimenti, previsti e patrimonio.
- Avviso backup dopo 30 giorni e cancellazione dati con doppia conferma.
- Stato della persistenza del browser in Impostazioni, con richiesta esplicita quando supportata.

## Limiti importanti

- Patrimonio e Movimenti restano indipendenti. L’assistente esegue un secondo salvataggio solo dopo la conferma esplicita. Aggiornamento massivo, conti deposito, investimenti, fotografie, previsti non registrati e modifiche o cancellazioni successive dei movimenti sono esclusi.
- La persistenza concessa dal browser riduce il rischio di eliminazione automatica dello storage, ma non è garantita e non sostituisce mai un backup esportato.
- Safari, l'uso fuori da HTTPS, la rimozione dell'app e le politiche di spazio del dispositivo possono rendere i dati locali non recuperabili.
- Nessuna sincronizzazione tra dispositivi: Safari e PWA installata possono avere archivi separati.

## Tecnologia

- HTML, CSS e JavaScript a moduli ES.
- IndexedDB, Web Crypto, Web App Manifest e Service Worker.
- Grafici SVG locali generati dall'app; nessuna libreria di grafici runtime.
- Hosting statico previsto su GitHub Pages o tramite il bundle per Home Assistant.

## Sviluppo locale

Capitale è un sito statico. Per eseguirlo localmente:

```bash
python3 -m http.server 8080
```

Apri `http://localhost:8080/index.html`. Usa un server HTTP, non l'apertura diretta del file, per caricare correttamente moduli ES e service worker.

### Test

Installa le dipendenze di sviluppo e avvia la suite:

```bash
npm install
npm test
```

In alternativa, quando le dipendenze sono già presenti:

```bash
node --test
```

La suite usa `fake-indexeddb` per la persistenza e `jsdom` per i test dell’interfaccia. Entrambe sono dipendenze di sviluppo.
Include fixture sintetiche di backup JSON e cifrati v1, v2 e v3, test di ripristino verso il formato corrente, migrazione diretta IndexedDB e rollback atomico. Gli stessi test sono eseguiti da GitHub Actions a ogni push e pull request.

## Conservazione e backup

Prima di eliminare per la prima volta il dettaglio di un archivio storico, Capitale chiede di salvare una copia completa e confermarne la conservazione in **Impostazioni → Backup e ripristino**. È possibile rimandare. I backup successivi contengono i riepiloghi mensili e le fotografie conservate. La copia precedente è necessaria per recuperare il dettaglio eliminato. La politica, i formati e il collaudo sono descritti in [Consolidamento mensile](docs/monthly-data-consolidation.md).

## Demo sintetica

Per esplorare le schermate senza dati personali, apri `http://localhost:8080/demo.html`. La demo utilizza un database IndexedDB separato e fixture sintetiche; dettagli in [docs/demo-data.md](docs/demo-data.md).

Per provare l’assistente, modifica il saldo di **Conto principale** da Patrimonio e accetta la proposta per registrare il movimento. Poi crea una nuova entrata o uscita da Movimenti, scegli il conto o i contanti e conferma l’anteprima. Ripeti annullando il secondo passaggio per verificare che il primo salvataggio resti valido. Per provare senza proposte, disattiva la preferenza in **Impostazioni → Movimenti**.

## Distribuzione

Il repository contiene un bundle statico per Home Assistant in [deploy/home-assistant/README.md](deploy/home-assistant/README.md). Copia l'intera cartella `deploy/home-assistant/capitale` in `/config/www/capitale/` e usa sempre lo stesso URL HTTPS indicato in quella guida.

GitHub Pages è un canale previsto ma non è attualmente configurato o verificato. Prima di qualsiasi release pubblica, seguire la checklist M7–M8 in [ROADMAP.md](ROADMAP.md), in particolare i test reali su Safari/iPhone, offline, aggiornamento e backup.

## Documentazione

- [CHANGELOG.md](CHANGELOG.md) raccoglie la versione corrente e le modifiche di ogni versione.
- [SPECIFICATIONS.md](SPECIFICATIONS.md): requisiti funzionali e tecnici.
- [ROADMAP.md](ROADMAP.md): stato delle milestone e verifiche pendenti.
- [Inserimento assistito tra conti e movimenti](docs/account-movement-assistant.md).
- [docs/](docs): decisioni e note di implementazione.

## Versionamento

In fondo alle **Impostazioni** è indicata la versione di Capitale in uso, anche offline. Confrontala con la versione prevista nel [changelog](CHANGELOG.md) o nel tag della versione distribuita.

Ogni merge in `main` produce una nuova versione dell’app. Prendi come base la versione in `package.json` su `main` e aggiorna la pull request prima della merge:

1. Incrementa la patch per correzioni e miglioramenti circoscritti (`1.0.0` → `1.0.1`) o la minor per nuove funzionalità e cambiamenti significativi (`1.0.0` → `1.1.0`). Esegui `npm version <versione> --no-git-tag-version` per aggiornare `package.json` e `package-lock.json` insieme.
2. Aggiorna `APP_VERSION` in `js/app-version.js` e aggiungi in testa al [changelog](CHANGELOG.md) una sezione `## [versione] - YYYY-MM-DD` con la data e un riepilogo delle modifiche. Conserva le voci precedenti.
3. Incrementa la revisione della cache in `sw.js` e `js/pwa-start.js`. Allinea il parametro `?v=` in `index.html`, `demo.html` e nell’elenco della cache di `sw.js`. Sincronizza questi file e `js/app-version.js` nella copia statica per Home Assistant.
4. Esegui `npm test` e attendi i controlli GitHub Actions della pull request. Se `main` avanza nel frattempo, aggiorna il branch e ricalcola la versione e la revisione della cache prima della merge.
5. Dopo la merge e i test su `main`, GitHub Actions crea il tag Git annotato `v<versione>` sul commit integrato. Per verificare la creazione, controlla il job `release-tag` e l’elenco dei tag del repository.

Lo schema IndexedDB, il formato dei backup e la revisione della cache del service worker seguono ciascuno il proprio versionamento. Il tag identifica il codice sorgente della versione. La checklist di distribuzione è nella [roadmap](ROADMAP.md).
