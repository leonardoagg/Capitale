# Demo sintetica

`demo.html` è una variante esplicita per prove e presentazioni. Carica i dati fittizi versionati in `js/demo/fixture.js` esclusivamente nel database IndexedDB separato `capitale-demo`; l'app normale (`index.html`) resta vuota al primo avvio e continua a usare `capitale`.

La fixture non contiene dati finanziari reali ed è riusata dal test `tests/demo-fixture.test.js`. Per azzerare una prova demo, usare «Cancella tutti i dati» dentro la demo e ricaricare la pagina: la fixture verrà ricreata se il database non contiene posizioni.
