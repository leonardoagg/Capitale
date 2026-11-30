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

- Verifica visuale su viewport iPhone rappresentative e desktop, incluso overflow orizzontale.
- Collaudo su Safari/iPhone reale in M7.
