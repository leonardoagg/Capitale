# M2 — Interfaccia e navigazione

## Implementazione

- Interfaccia mobile-first Dark finanziaria con token di colore, safe area iOS, barra inferiore persistente, focus visibile e supporto `prefers-reduced-motion`.
- Navigazione locale tra Home, Patrimonio, Movimenti e Analisi; Impostazioni accessibile dalla Home e con ritorno esplicito.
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
