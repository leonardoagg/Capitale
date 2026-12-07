# Consolidamento mensile

## Regole dell’archivio

La finestra attiva comprende il mese civile locale corrente e i due precedenti. Per esempio, a dicembre 2026 contiene ottobre, novembre e dicembre. Il 1° gennaio 2027 entra gennaio ed esce ottobre. Capitale verifica la finestra all’avvio, al ritorno in primo piano e dopo il ripristino. Mentre l’app è visibile, un timer attende il prossimo inizio di mese locale. Un passaggio lungo viene diviso secondo il limite dei timer del browser.

Per ogni mese precedente con dati si conservano le entrate e le uscite effettivamente registrate e fino a due fotografie, quella iniziale e quella finale. Le date, i valori, il capitale investito e le righe storiche delle fotografie conservate rimangono quelli originali. Se due o più fotografie condividono la stessa data, l’ordine usa anche il timestamp di creazione e l’ID. I grafici mantengono la rappresentazione giornaliera esistente, con un punto per data. Posizioni correnti, categorie, saldi e dati degli investimenti correnti rimangono indipendenti.

I movimenti dettagliati e le fotografie intermedie vengono rimossi definitivamente dalla base dati. Anche i percorsi di inserimento assistito verificano il mese nella transazione di salvataggio. I record storici conservati sono di sola lettura dopo un arretramento dell’orologio. La finestra segue l’orologio locale anche se viene portato avanti. I movimenti futuri provenienti da vecchi archivi sono preservati in sola lettura finché il mese diventa attivo.

I Movimenti previsti conservano solo le istanze del mese corrente e dei mesi futuri. L’eliminazione riguarda le istanze, comprese le entrate previste e le spese previste ricorrenti. Il modello mantiene le proprie regole. La riapertura di un mese scaduto non rigenera istanze, anche dopo aver riportato indietro l’orologio. Un previsto può diventare un movimento registrato nel mese corrente, con la conferma già prevista dalla funzione Registra.

## Schema, transazioni e backup

| Componente | Versione |
|---|---|
| Versione applicativa (`package.json`) | `1.0.0` |
| Schema IndexedDB | `3` |
| Formato interno JSON | `3` con lettura da `1` e `2` |
| Contenitore AES-256-GCM | `1` |
| Cache della PWA | `capitale-shell-v65` |

- Lo store `monthlySummaries` usa il mese `YYYY-MM` come chiave `id`. I record con movimenti contengono `incomeCents` e `expenseCents`. Il bilancio è derivato. Nei mesi che contengono soltanto fotografie il record ha solo l’ID e il grafico economico distingue l’assenza di movimenti dal bilancio zero. I mesi privi di informazioni non occupano un record.
- Il passaggio da IndexedDB v1/v2 a v3 aggiunge lo store e contrassegna gli archivi esistenti con movimenti, previsti o fotografie. La migrazione di schema conserva tutti i record. Il consolidamento usa una transazione separata che legge i dati effettivi, salva i riepiloghi e cancella i dettagli, le righe delle fotografie intermedie e le istanze previste scadute. La revisione del backup appartiene alla stessa transazione. L’evento per il webhook viene pubblicato a commit completato. I controlli senza modifiche non producono revisioni.
- La preferenza tecnica `retention.plannedBefore` conserva la soglia già applicata alla cancellazione dei previsti. Nei modelli ricorrenti `lastGeneratedMonth` ricorda l’ultima generazione. L’indice delle occorrenze mantiene l’unicità nel mese. `retention.safetyCopy` indica una procedura ancora da autorizzare. Nel backup questa indicazione è un booleano. Localmente serve a legare la conferma a una specifica installazione dei dati e alla revisione esportata.
- Il formato 3 conserva tutti i dati superstiti. Le versioni precedenti dell’app rifiutano i backup in formato 3. Si possono ripristinare sia i file storici v1/v2 sia i backup v3 che richiedono un’ulteriore verifica dei mesi scaduti. La validazione rifiuta, fra gli altri casi, riepiloghi duplicati, movimenti dettagliati in un mese consolidato e riferimenti a fotografie mancanti.
- Il backup automatico rimane facoltativo. Usa il medesimo archivio completo e cifrato, dopo il commit, con la gestione delle revisioni, delle conferme e dei ritentativi già esistente. Una rete o un webhook indisponibili non impediscono il consolidamento locale.
- La shell v65 attende la chiusura delle schede controllate dalla versione precedente prima di sostituire la cache. La pagina verifica la versione del service worker prima di caricare il modulo che apre IndexedDB. Per completare un aggiornamento lasciare che la nuova cache venga scaricata online, poi chiudere tutte le schede dell’app e riaprirla.

## Prima cancellazione e ripristino

1. Aprire **Impostazioni → Backup e ripristino** dal promemoria in Home.
2. Scaricare la copia preliminare JSON oppure indicare una password e scaricare la copia cifrata. La copia contiene i record originali. Il download avviato e l’esito di un webhook non attestano la conservazione del file.
3. Controllare il file in File, iCloud Drive o nella cartella dei download. Selezionare la conferma di averlo conservato e premere **Conferma consolidamento**. Se nel frattempo cambia la revisione dell’archivio, preparare una nuova copia.
4. Si può chiudere la schermata e rimandare. Capitale mantiene i dati e blocca le modifiche fuori dalla finestra attiva. Dopo la prima conferma, il consolidamento si esegue automaticamente.

Per un ripristino, verificare il file e confermare la sostituzione completa. Quando il file storico contiene dettagli da eliminare, si può confermare che si conserverà il file originale. In alternativa l’archivio viene ripristinato integralmente e resta in attesa di una copia confermata. Una nuova installazione vuota parte senza questo passaggio. Per consultare il dettaglio di una vecchia copia occorre ripristinarla in un’istanza di prova separata e lasciare in sospeso il consolidamento. L’export CSV dei movimenti contiene il dettaglio disponibile e il backup completo contiene anche lo storico consolidato.

## Collaudo su iPhone

Usare un’origine HTTPS di prova e soltanto dati sintetici.

1. Installare dalla schermata Home la versione precedente. Inserire o ripristinare movimenti, almeno tre fotografie nello stesso mese storico, un previsto scaduto e un modello ricorrente. Annotare saldi correnti, totali e date delle fotografie.
2. Avviare online la versione precedente con il worker aggiornato, poi chiudere tutte le schede e riaprire dall’icona. Rimandare la copia e verificare che lo storico rimanga esportabile e che i mesi scaduti siano di sola lettura.
3. Salvare la copia preliminare cifrata in File o iCloud Drive. Individuarla e verificarne la leggibilità su una seconda istanza di prova. Tornare a Capitale e confermare la conservazione. Confrontare totali mensili e annuali, fotografie, grafici e patrimonio corrente.
4. Attivare la modalità aereo. Riaprire la PWA, navigare fra i mesi attivi e consolidati e creare un movimento attivo. Provare il cambio di mese mentre è in primo piano con un archivio di prova, poi riprovare al ritorno dal secondo piano. Provare anche a chiudere l’app durante l’operazione e verificarne l’esito alla riapertura. Controllare persistenza, ricorrenze e assenza di duplicati.
5. Ripristinare sia il file preliminare sia un nuovo backup v3, su origini di prova distinte. Controllare i totali, il comportamento della conferma e il rifiuto di password errata o file alterato. Se disponibile un webhook di prova, verificare che l’invio successivo al consolidamento contenga una copia autonoma v3 e che un errore temporaneo venga ritentato.
