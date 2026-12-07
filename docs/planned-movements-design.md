# Movimenti previsti — decisioni approvate

## Confini

I previsti sono un terzo registro locale, separato sia dal patrimonio sia dai movimenti registrati. Sono una proiezione dichiarata e non una fonte di saldo o riconciliazione. La conversione in registrato richiede sempre un'azione utente e non influenza il patrimonio.

## Ricorrenze senza futuro precompilato

Un modello ricorrente non è una serie già materializzata di record futuri. Quando l’app verifica il mese corrente, l’indice `templateId + YYYY-MM` e il mese di ultima generazione impediscono di creare una seconda istanza. La generazione riguarda solo il mese corrente. Questa scelta evita previsioni indefinite e rende l'apertura idempotente anche in più schede.

Un modello creato nel mese corrente materializza subito l'istanza corrente. Modifiche al modello agiscono sulle prossime generazioni; le istanze esistenti mantengono lo storico delle decisioni del mese. Il giorno 29–31 viene adattato all'ultimo giorno civile disponibile.

## Conversione

«Registra» valida nuovamente i dati, inserisce il Movimento registrato e rimuove l'istanza prevista nella stessa transazione IndexedDB. Un errore annulla l'intera operazione. La regola ricorrente rimane attiva e il modello ricorda che il mese è già stato generato. Le istanze scadute vengono eliminate durante il [consolidamento mensile](monthly-data-consolidation.md).

## Implementazione completata

1. Migrazione IndexedDB versionata: nuovi store e indici; backup/restore/CSV validati senza esportare sicurezza locale.
2. Dominio: validazione, totali previsti, date ricorrenti e generazione idempotente del mese corrente.
3. UI Movimenti: schede Registrati/Previsti, CRUD, conversione e totali arancioni.
4. UI Impostazioni: CRUD dei modelli ricorrenti e collegamento rapido dall'istanza al modello.
5. Home: patrimonio previsto in arancione, calcolato solo con il netto previsto.
6. Test: migrazione, confini mese, 29–31, idempotenza, conversione atomica, indipendenza da patrimonio/registrati, backup e demo sintetica.
