# Registro delle modifiche di Capitale

## [1.1.0] - 2026-12-16

- **Patrimonio e Movimenti.** Pannello di modifica dedicato per posizioni, registrati e previsti, con conferma prima di scartare modifiche e ritorno alla riga di origine.
- **Analisi.** Il Bilancio mensile mostra gli importi sotto i mesi del grafico. La nuova tabella riporta il totale e il dettaglio mensile o annuale del periodo scelto.
- **Navigazione.** L’ingranaggio rimane in alto nelle quattro sezioni. La freccia delle Impostazioni riporta alla sezione di provenienza con i filtri selezionati.
- Cache offline v68. Schema IndexedDB e formato dei dati del backup invariati alla versione 3.

## [1.0.2] - 2026-12-07

- **Movimenti.** I tre puntini di Previsti e Registrati aprono un pannello dal basso. Le azioni, inclusa l’eliminazione con conferma, sono raggiungibili anche sull’ultima riga.

## [1.0.1] - 2026-12-07

- Mostrata in fondo alle Impostazioni la versione di Capitale in uso, disponibile anche offline.

## [1.0.0] - 2026-12-07

- Prima versione registrata di Capitale. La PWA usa IndexedDB per i dati locali e un service worker per l’apertura offline dopo il primo caricamento.
- **Patrimonio.** Gestione di conti correnti, conti deposito, contanti, ETF e obbligazioni. Aggiornamento manuale singolo o massivo, fotografie dello storico e riepiloghi di liquidità e investimenti.
- **Movimenti.** Registrazione manuale di entrate e uscite, categorie personalizzabili e bilanci mensili. Previsti una tantum e ricorrenti, conversione esplicita in movimenti registrati e proiezioni separate del bilancio mensile e del patrimonio a fine mese.
- **Inserimento assistito.** Proposta facoltativa tra un movimento effettivo e il saldo di un conto corrente o dei contanti. Ogni salvataggio aggiuntivo richiede conferma esplicita.
- **Consolidamento mensile.** Il dettaglio dei movimenti registrati e delle fotografie è conservato nei tre mesi attivi. Per i mesi chiusi restano i totali e fino a due fotografie. La prima cancellazione richiede la conferma di una copia di sicurezza. I previsti scaduti vengono eliminati e le regole ricorrenti conservate.
- **Home e Analisi.** Interfaccia Dark ottimizzata per iPhone, cinque grafici SVG locali, filtri per periodo, bilancio mensile e oscuramento degli importi.
- **Backup e privacy.** PIN facoltativo, esportazione CSV, backup JSON e cifrato, ripristino validato e atomico, backup automatico cifrato via webhook su attivazione dell’utente. Schema IndexedDB 3 e formato dei dati del backup 3, con compatibilità verificata dai formati storici. L’involucro cifrato usa il formato 1.
- **Collaudo.** Le verifiche di installazione, offline, aggiornamento e recupero dei backup su iPhone reale sono ancora da completare. La checklist è nella [roadmap](ROADMAP.md).
