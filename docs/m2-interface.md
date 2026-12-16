# M2 — Interfaccia e navigazione

## Implementazione

- Interfaccia mobile-first Dark finanziaria con token di colore, safe area iOS, barra inferiore persistente, focus visibile e supporto `prefers-reduced-motion`.
- Navigazione locale tra Home, Patrimonio, Movimenti e Analisi; Impostazioni accessibili da tutte e quattro le sezioni, con ritorno alla sezione di provenienza.
- Stati vuoti trasparenti: nessun valore patrimoniale, grafico, rendimento o dato dimostrativo è inventato.
- Il controllo occhio è già operativo per la riservatezza visiva degli importi mostrati; non è una misura di sicurezza o cifratura.
- Le Impostazioni comprendono categorie, ricorrenze previste, backup/ripristino, PIN, cancellazione locale e stato della persistenza dello storage.

## Verifica browser desktop locale

Il 2026-11-27 sono state aperte e controllate nel browser locale Home, Patrimonio, Movimenti, Analisi e Impostazioni. Sono state verificate le etichette accessibili dei controlli e gli stati espliciti delle funzioni disponibili.

## Pendenti

- Collaudo su Safari/iPhone reale in M7.

## Panoramica per iPhone · 2 dicembre 2026

Il totale patrimoniale, la proiezione in arancione e lo storico occupano la prima scheda. Su iPhone il grafico segue il totale. A partire da 800 px i due blocchi si affiancano. I filtri hanno un bersaglio minimo di 44 × 44 px. La trama decorativa e le icone sono SVG locali.

La distanza tra i punti dello storico segue il tempo trascorso fra fotografie. Una sola rilevazione produce un solo punto. La composizione mostra le quote di liquidità e investimenti quando il totale è positivo e tutte le posizioni attive hanno valori non negativi. Negli altri casi restano consultabili i valori in elenco.

Verificati nel browser integrato i cinque contesti a 320 × 568, 390 × 844 e 1280 × 720, con larghezza del documento uguale a quella della viewport in ciascun caso. Verificati anche la scorciatoia di inserimento dalla Home, il periodo con una sola fotografia, l’oscuramento degli importi e il primo avvio vuoto. Il collaudo con tastiera iOS e in modalità standalone su iPhone fisico è previsto in M7.

## Patrimonio, Movimenti, Analisi e Impostazioni · 2 dicembre 2026

Patrimonio riunisce conti e strumenti in due elenchi tattili, con la scheda di dettaglio accessibile dall’intera riga. Movimenti mette in evidenza il bilancio del registro selezionato e mantiene la proiezione mensile in una scheda dedicata. In Analisi il selettore distingue patrimonio e movimenti. Il mese della ripartizione delle spese si cambia direttamente sopra il grafico. In Impostazioni ogni riga apre il relativo pannello e mostra lo stato del PIN o del backup quando pertinente.

Nella demo locale sono stati provati i dettagli di un ETF, il cambio mese, il modulo dei previsti, i due ambiti di Analisi, il filtro a una fotografia e l’oscuramento degli importi. Sono stati aperti i pannelli categorie, ricorrenze, backup e PIN. Le pagine principali sono state misurate a 320, 390 e 1280 px senza scorrimento orizzontale. Il collaudo su dispositivo fisico resta nella checklist M7.

## Azioni dei movimenti · 7 dicembre 2026

I tre puntini di Previsti e Registrati aprono lo stesso pannello dal basso. Il dialogo nativo rende inattiva la pagina sottostante mentre è aperto, compresa la barra inferiore. Il pannello rispetta la safe area e scorre internamente se lo spazio è ridotto. Si chiude con «Chiudi», un tocco all’esterno o Escape, riportando il focus ai tre puntini. «Elimina» apre la conferma prima di cancellare il movimento selezionato.

Verificati con la demo sintetica l’ultimo elemento dei due elenchi, l’apertura del modello ricorrente, l’annullamento e la conferma dell’eliminazione. Collaudo in Chrome a 320 × 568, 390 × 844 e 1280 × 720, con riapertura offline, e in WebKit a 390 × 844. In Chrome a 390 × 844, dopo la chiusura di tutte le schede l’aggiornamento della cache da v65 a v66 ha conservato un previsto sintetico e il nuovo pannello si è aperto anche offline. La stessa prova è passata con l’aggiornamento da v66 a v67 per Capitale 1.0.2.

**Verifica pendente su iPhone:** in Safari e dalla PWA installata, aprire la demo, entrare in Movimenti e scorrere fino all’ultima riga di ciascuna scheda. Aprire i tre puntini, verificare che «Elimina» sia interamente visibile e annullare la conferma. Ripetere dopo avere ruotato il dispositivo.

## Modifiche e bilancio · 16 dicembre 2026

Il dialogo nativo di modifica riusa il pannello dei tre puntini. L’intestazione e i comandi restano fuori dall’area scorrevole dei campi. Il pannello segue la porzione visibile del browser quando si apre la tastiera. La chiusura confronta i valori con quelli iniziali e richiede conferma se sono cambiati. Dopo l’eventuale assistente, il focus torna al controllo della riga, oppure alla sezione attiva se la riga è scomparsa. L’ingranaggio è disponibile sulle quattro pagine principali durante lo scorrimento. Durante la modifica il dialogo mantiene il focus.

Il grafico ripartisce lo spazio disponibile tra colonne intere in base alla larghezza necessaria per gli importi. La tabella condivide i mesi e il totale del grafico. Una finestra mobile di 24 mesi da aprile 2024 a marzo 2026 ha tre righe annuali, da aprile a dicembre 2024, tutto il 2025 e da gennaio a marzo 2026. Si sommano solo i mesi selezionati con registrazioni. La media resta mensile. I filtri, la vista e la posizione di ritorno sono temporanei. Non sono necessari nuovi campi in IndexedDB o nei backup.

### Prova da ripetere su iPhone

1. Aprire la demo in Safari e nella PWA. Modificare un’obbligazione, un registrato e un previsto dai tre puntini. Con tastiera aperta raggiungere l’ultimo campo, verificare che restino accessibili «Annulla» e «Salva modifiche», annullare lo scarto e infine salvare.
2. In Analisi → Movimenti verificare valori positivi e negativi a quattro cifre, ruotare il telefono, scorrere tra anni e confrontare il grafico con la tabella per tutti i periodi. Provare l’occhio in entrambe le viste.
3. Scorrere la tabella, aprire le Impostazioni e tornare indietro. Controllare vista, anno e posizione di scorrimento. Ripetere dopo la riapertura offline.
