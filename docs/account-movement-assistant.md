# Inserimento assistito tra conti e movimenti

L’interfaccia propone un secondo inserimento solo dopo il commit di una modifica singola del saldo, di una nuova registrazione effettiva o della conversione esplicita di un previsto. La proposta e la selezione vivono in memoria per la durata del flusso. Il conto selezionato e il movimento salvato restano record indipendenti.

L’anteprima e l’applicazione della variazione usano lo stesso calcolo in centesimi. Alla conferma, una transazione IndexedDB di lettura e scrittura confronta saldo e tipologia con l’anteprima. Se il conto è cambiato richiede un’altra conferma. La transazione aggiorna la posizione, la fotografia più recente di oggi o una nuova fotografia del giorno, e tutte le sue righe a partire dalle posizioni attive. La data civile deriva dall’orario locale della conferma. Il movimento mantiene la propria data.

Il movimento aggiuntivo usa il modulo ordinario con tipo e importo fissi. La transazione controlla che la categoria esista, sia attiva e corrisponda al tipo di movimento e, per un’uscita, alla tipologia di spesa. Annullamenti ed errori lasciano il salvataggio precedente disponibile.

## Persistenza e distribuzione

La preferenza booleana `movements.accountAssistant` usa il record generico `{ key, value }` di `settings`. Un valore assente equivale ad attivo. Il backup include la preferenza attraverso l’export di `settings` già previsto. Il database resta allo schema 2 e il backup resta al formato 2, con ripristino dei formati storici supportati. Le fixture storiche restano immutate.

Il backup automatico rileva ogni scrittura finanziaria tramite il meccanismo esistente. Ognuna delle due operazioni confermate può produrre una revisione distinta e la fotografia patrimoniale compare nel backup solo a commit ultimato. Cambiare la preferenza, aprire un’anteprima o rifiutare la proposta lascia invariata la revisione.

La cache v64 include tutti i moduli dell’assistente. Dopo aver copiato il bundle, apri l’app online e attendi l’attivazione del nuovo service worker, poi chiudi e riapri l’app. La demo usa un database sintetico separato e funziona anche offline.

## Collaudo su iPhone

Servi la demo tramite HTTPS, aprila in Safari e verifica entrambi i flussi in modalità standalone e dopo una riapertura in modalità aereo. Controlla chiusura dei dialoghi, scroll, tastiera e mascheramento degli importi. Ripeti con il PIN attivo e prova il ripristino da un backup sintetico su un’istanza di collaudo.
