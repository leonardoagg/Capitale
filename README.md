# Capitale

**Il tuo patrimonio. Le tue spese. Il tuo controllo.**

Capitale è una PWA locale per la gestione personale di patrimonio e movimenti mensili, progettata soprattutto per iPhone. Non richiede account, backend, collegamenti bancari o servizi a pagamento: IndexedDB nel browser resta la fonte primaria dei dati finanziari. L’invio di copie cifrate richiede l’attivazione del backup automatico e una destinazione scelta dall’utente.

> Stato: sviluppo in corso. Le funzioni principali sono implementate e testate in ambiente automatico; installazione, offline, aggiornamento e recupero backup su iPhone reale restano da collaudare. Non è ancora configurata una pubblicazione GitHub Pages verificata.

## Funzionalità disponibili

### Patrimonio

- Conti correnti, conti deposito liberi o vincolati, ETF, obbligazioni e contanti.
- Aggiornamento manuale con fotografie atomiche dello storico.
- Correzione ed eliminazione delle fotografie, archiviazione delle posizioni e dettagli degli investimenti.
- Totali di liquidità, investimenti, capitale investito e plus/minusvalenza non realizzata.

### Movimenti

- Entrate e uscite registrate manualmente, con categorie personalizzabili e tre tipologie di spesa.
- Riepiloghi mensili separati dal patrimonio.
- Movimenti previsti una tantum e ricorrenti, sempre distinti dai registrati.
- Conversione atomica di un previsto in movimento registrato, senza modificare il patrimonio.

### Home e analisi

- Panoramica di patrimonio, liquidità, investimenti e movimenti del mese.
- Patrimonio previsto a fine mese, calcolato esclusivamente dal netto dei movimenti previsti.
- Cinque grafici SVG locali: andamento e distribuzione patrimonio, andamento investimenti, entrate/uscite mensili e suddivisione delle spese.
- Nessuna dipendenza runtime da Chart.js, CDN o font remoti.

### Privacy, backup e sicurezza

- Database IndexedDB locale, PIN facoltativo per bloccare l'interfaccia e oscuramento visivo degli importi.
- Backup JSON completo e backup cifrato con Web Crypto; ripristino validato e atomico.
- [Backup automatico tramite webhook](docs/automatic-webhook-backup.md), facoltativo e configurabile per installazione in **Impostazioni → Backup e ripristino → Backup automatico**.
- Esportazione CSV di movimenti, previsti e patrimonio.
- Avviso backup dopo 30 giorni e cancellazione dati con doppia conferma.
- Stato della persistenza del browser in Impostazioni, con richiesta esplicita quando supportata.

## Limiti importanti

- Patrimonio e movimenti sono sistemi indipendenti: una spesa non modifica un saldo e un aggiornamento patrimoniale non crea movimenti.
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

La suite usa `fake-indexeddb` esclusivamente in sviluppo; l'app distribuita non ha dipendenze runtime esterne.
Include fixture storiche sintetiche di backup JSON e cifrati, test di ripristino verso il formato corrente, migrazione diretta IndexedDB e rollback atomico. Gli stessi test sono eseguiti da GitHub Actions a ogni push e pull request.

### Demo sintetica

Per esplorare le schermate senza dati personali, apri `http://localhost:8080/demo.html`. La demo utilizza un database IndexedDB separato e fixture sintetiche; dettagli in [docs/demo-data.md](docs/demo-data.md).

## Distribuzione

Il repository contiene un bundle statico per Home Assistant in [deploy/home-assistant/README.md](deploy/home-assistant/README.md). Copia l'intera cartella `deploy/home-assistant/capitale` in `/config/www/capitale/` e usa sempre lo stesso URL HTTPS indicato in quella guida.

GitHub Pages è un canale previsto ma non è attualmente configurato o verificato. Prima di qualsiasi release pubblica, seguire la checklist M7–M8 in [ROADMAP.md](ROADMAP.md), in particolare i test reali su Safari/iPhone, offline, aggiornamento e backup.

## Documentazione

- [SPECIFICATIONS.md](SPECIFICATIONS.md): requisiti funzionali e tecnici.
- [ROADMAP.md](ROADMAP.md): stato delle milestone e verifiche pendenti.
- [docs/](docs): decisioni e note di implementazione.
