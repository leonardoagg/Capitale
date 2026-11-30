# Grafici SVG locali

## Decisione

Capitale usa grafici SVG generati localmente dall'app e non adotta Chart.js o altre librerie di grafici runtime. La decisione evita una dipendenza aggiuntiva, mantiene il bundle statico leggero e rende ogni risorsa disponibile offline senza CDN.

## Copertura

Le cinque visualizzazioni sono andamento e distribuzione del patrimonio, andamento degli investimenti, entrate e uscite mensili e suddivisione delle spese. Usano soltanto snapshot, posizioni e movimenti locali: non inventano punti, rendimenti o quotazioni.

## Vincoli di rendering

- Ogni grafico espone nome, legenda e stati vuoti tramite testo e attributi accessibili.
- Con importi oscurati non devono comparire importi negli assi, nelle etichette o in eventuali interazioni future.
- Saldi negativi, totali nulli e una sola fotografia ricevono una rappresentazione esplicita, non una ripartizione fuorviante.
- Eventuali tooltip tattili futuri devono rispettare gli stessi vincoli e la preferenza `prefers-reduced-motion`.
