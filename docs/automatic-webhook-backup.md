# Backup automatico tramite webhook

## Configurazione

Apri **Impostazioni → Backup e ripristino → Backup automatico**. Attiva l’interruttore, configura l’URL HTTPS completo della destinazione e imposta una password di almeno otto caratteri. Ad esempio, `https://example.com/webhook/backup` rappresenta un endpoint dimostrativo. L’URL può includere percorso e query scelti dal destinatario. Il browser richiede un URL privo di credenziali integrate nella forma `utente:password@`.

L’URL completo appare tramite **Mostra o modifica destinazione**. Ogni installazione mantiene la propria configurazione locale. Premi **Esegui backup adesso** e conferma il primo invio. La conferma è richiesta di nuovo quando cambi destinazione o completi un ripristino. Una nuova installazione con le sole categorie predefinite attende dati da salvare, anche se il primo invio è stato autorizzato. «Cancella tutti i dati» elimina anche la configurazione locale.

## Quando parte un backup

Un salvataggio riuscito di posizioni, fotografie patrimoniali, movimenti, previsti, modelli ricorrenti o categorie porta l’archivio in attesa. Le operazioni composte condividono la stessa revisione. Rientrano l’aggiornamento massivo, la registrazione di un previsto e la creazione di una ricorrenza con la prima istanza. La generazione automatica conta quando crea nuove istanze. Le istanze conservate mantengono la provenienza anche se il modello viene eliminato. Un consolidamento riuscito produce una revisione atomica. Il webhook riceve il backup completo nel formato 3 dopo il commit, secondo le conferme e i ritentativi già previsti.

Le preferenze grafiche, il PIN, la navigazione, le operazioni annullate, i salvataggi equivalenti e i metadati tecnici lasciano invariata la revisione funzionale. Se più modifiche riportano i dati all’ultimo stato accettato, l’app aggiorna la revisione locale senza un ulteriore POST. **Esegui backup adesso** avvia il tentativo in attesa o una prima copia. Dopo un cambio di password si può usare il pulsante per inviare una copia con la nuova cifratura.

## Invio e responsabilità del destinatario

Capitale esegue un POST HTTPS con `Content-Type: application/json`. Il body è direttamente l’oggetto JSON del formato cifrato esistente.

| Proprietà | Valore |
|---|---|
| `format` | `capitale-encrypted-backup` |
| `formatVersion` | `1` |
| `algorithm` | `AES-256-GCM` |
| `kdf` | `name: PBKDF2`, `hash: SHA-256`, `iterations: 310000`, `salt` casuale in Base64 |
| `iv` | 12 byte casuali in Base64 |
| `ciphertext` | Backup JSON completo v2 cifrato e autenticato, codificato in Base64 |

Il certificato TLS deve essere valido per il browser. Un endpoint su un’origine diversa deve rispondere al preflight CORS (`OPTIONS`) autorizzando l’origine dell’app, il metodo `POST` e l’header `Content-Type`. Anche la risposta al POST deve autorizzare l’origine. Il browser invia la richiesta senza cookie, non segue redirect e non usa la cache. Il destinatario può rispondere con un 2xx e un body vuoto.

**Ultimo invio accettato** registra il momento in cui Capitale riceve un HTTP 2xx. La conservazione, la rotazione e la verifica dei file spettano al destinatario. Un rifiuto HTTP 413 mantiene l’aggiornamento in attesa. Il destinatario può aumentare il limite del payload. Ciascun invio è una copia completa.

## Cifratura e recupero

La password è indipendente dal PIN. Con Web Crypto, Capitale la importa in una chiave PBKDF2 non esportabile e la conserva, se supportato, in IndexedDB. Ogni invio deriva una nuova chiave AES-256-GCM con un sale casuale e usa un nuovo IV. Chi può eseguire codice nel contesto dell’app può comunque usare la chiave conservata dal browser. Se il browser non riesce a persisterla, Capitale conserva la chiave in memoria e usa un riscontro cifrato locale per verificare la password al successivo sblocco.

Per il ripristino, salva il body ricevuto come file JSON e usa **Verifica file per ripristino** con la password utilizzata per quell’invio. Il file è autonomo anche dopo perdita dell’archivio, reinstallazione o cambio di dispositivo. Impostazioni del webhook, chiavi, PIN, riscontri crittografici e metadati di consegna restano esclusi dai backup. Le copie precedenti a un cambio di password richiedono la password in uso al momento dell’invio.

## Offline, ritentativi e stati

IndexedDB conserva la revisione da inviare. Alla riapertura, al ritorno in primo piano, al ritorno online, alla successiva modifica funzionale o allo sblocco della cifratura, Capitale prova a inviare l’archivio aggiornato. Dopo errori l’attesa parte da 15 secondi e raddoppia, fino a 15 minuti. Sono previsti fino a cinque ritentativi a tempo per sequenza, poi l’app attende un nuovo evento. Il pulsante manuale può anticipare l’attesa.

- **Disattivato / Da configurare** — attiva la funzione e configura destinazione e cifratura.
- **Primo invio da confermare / Invio dopo il ripristino da confermare** — usa il pulsante e conferma la destinazione.
- **Cifratura da sbloccare** — inserisci la password della sessione.
- **Backup in corso / Modifiche in attesa** — l’app sta lavorando oppure l’ultima revisione è ancora da inviare.
- **Offline / Destinazione non raggiungibile / Tempo di risposta scaduto** — i dati rimangono in attesa. Il browser può riferire CORS, TLS, redirect e problemi di rete come lo stesso errore.
- **Invio rifiutato / Backup troppo grande** — il destinatario ha rifiutato il POST. Le modifiche restano in attesa.
- **Invio accettato** — il destinatario ha risposto con un HTTP 2xx.

La PWA effettua ritentativi mentre è aperta e in primo piano. I Web Locks coordinano gli invii fra schede della stessa installazione. Se il browser non offre Web Locks la funzione segnala che l’invio automatico non è disponibile. La modalità demo usa un archivio separato e non esegue invii. Dopo un timeout il destinatario potrebbe ancora completare una richiesta già ricevuta, secondo il proprio comportamento.

## Persistenza e collaudo

La revisione viene aggiornata nella transazione di scrittura dei dati funzionali. Lettura dell’archivio e revisione condividono una transazione. L’accettazione aggiorna soltanto la revisione della copia inviata. I metadati e la chiave occupano due chiavi nello store locale `security` già esistente. Schema IndexedDB 2, formato JSON 2 e contenitore cifrato 1 restano compatibili. Il ripristino preserva la configurazione locale di destinazione e richiede conferma per il prossimo invio.

Per il collaudo su iPhone, usa un’installazione di prova e un destinatario simulato. Configura la funzione, invia e ripristina una copia cifrata. Cambia un movimento in modalità aereo, chiudi e riapri la PWA, poi torna online e verifica l’aggiornamento. Ripeti dopo un ripristino per verificare la nuova conferma.
