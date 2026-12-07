# M3 — Patrimonio e investimenti

## Incremento corrente

È disponibile l’inserimento locale delle cinque tipologie di posizione: conto corrente, conto deposito, ETF, obbligazione e contanti. L’inserimento richiede nome e valore attuale; per ETF e obbligazioni richiede anche il capitale investito. I conti deposito possono essere marcati liberi o vincolati.

Ogni inserimento crea una fotografia completa delle posizioni attive e la salva atomicamente con la nuova posizione. Non viene creato né alterato alcun Movimento.

## Verifica browser locale

Il 2026-11-27 è stata inserita una posizione sintetica «Conto di prova» da 1.250,50 € sull’origine locale di test. Il totale e l’elenco si sono aggiornati dopo il commit IndexedDB. I dati di prova appartengono esclusivamente a quell’origine browser e non sono nel repository.

## Storico e correzioni

La sezione Patrimonio include ora lo **Storico**, ordinato dalla fotografia più recente. Ogni fotografia mostra data effettiva, numero di posizioni e totale memorizzato; non vengono generati punti intermedi.

Nei mesi attivi la correzione sostituisce atomicamente tutte le righe della fotografia selezionata. Se è l'ultima fotografia, aggiorna nella medesima transazione anche i valori correnti delle posizioni ancora attive presenti in essa; se è una fotografia precedente, modifica solo lo storico. L'eliminazione rimuove atomicamente fotografia e righe relative, ma non le anagrafiche o i valori correnti delle posizioni: questo evita di inventare un nuovo valore corrente quando si elimina l'ultima rilevazione.

Le posizioni archiviate restano rappresentate attraverso le righe storiche già salvate. Nessuna operazione sullo storico crea o modifica Movimenti.

## Stato successivo

Sono disponibili anche gruppi per tipologia, schede di dettaglio e i campi informativi previsti. I grafici SVG e la sincronizzazione delle viste Analisi sono stati completati in M5; le verifiche browser/iPhone trasversali restano nella roadmap.

Per i mesi consolidati rimangono la prima e l’ultima fotografia effettive. Le fotografie conservate e le relative righe sono di sola lettura. Vedi [Consolidamento mensile](monthly-data-consolidation.md).
