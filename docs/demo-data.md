# Demo sintetica

`demo.html` è una variante esplicita per prove e presentazioni. Carica i dati fittizi in `js/demo/fixture.js` esclusivamente nel database IndexedDB separato `capitale-demo-v2`; l'app normale (`index.html`) resta vuota al primo avvio e continua a usare `capitale`.

La fixture non contiene dati finanziari reali ed è riusata dal test `tests/demo-fixture.test.js`. Per azzerare una prova demo, usare «Cancella tutti i dati» dentro la demo e ricaricare la pagina: la fixture verrà ricreata se il database non contiene posizioni.

Una demo appena inizializzata offre registrazioni sintetiche dal 2024 al 2026 per provare il Bilancio mensile, con mesi in positivo, in negativo, a zero e senza movimenti. Le demo già inizializzate mostrano il grafico con i movimenti salvati in quella demo.

Dalla demo si possono provare il filtro indipendente di Andamento investimenti in Analisi → Patrimonio e i menu «Periodo» e «Anno» del Bilancio mensile in Analisi → Movimenti. La demo carica gli stessi componenti dell’app.
