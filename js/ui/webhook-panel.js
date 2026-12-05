const STATUS_LABELS = {
  disabled: "Disattivato",
  configuration: "Da configurare",
  confirm: "Primo invio da confermare",
  "confirm-restore": "Invio dopo il ripristino da confermare",
  locked: "Cifratura da sbloccare",
  "key-unavailable": "Chiave non disponibile. Configura di nuovo la password.",
  sending: "Backup in corso…",
  accepted: "Invio accettato",
  pending: "Backup in attesa",
  offline: "Offline. Il backup resta in attesa.",
  network: "Destinazione non raggiungibile. Verifica rete, HTTPS e CORS.",
  http: "Invio rifiutato dal destinatario.",
  timeout: "Tempo di risposta scaduto.",
  "too-large": "Backup troppo grande per la destinazione.",
  empty: "Archivio vuoto. Il primo invio attende dati da salvare.",
  preparation: "Preparazione del backup non riuscita.",
  storage: "Stato del backup non disponibile.",
  unsupported: "Backup automatico non disponibile in questo browser."
};

export function webhookPanel(backup, { element, button, inputField }) {
  const panel = element("section", "backup-panel automatic-backup-panel");
  panel.setAttribute("aria-label", "Backup automatico");
  panel.append(element("h3", "setting-title", "Backup automatico"));
  if (!backup) {
    panel.append(element("p", "empty-copy", "Disponibile nell’archivio personale di Capitale."));
    return { panel };
  }

  const toggleLabel = element("label", "webhook-switch");
  const toggle = element("input");
  toggle.type = "checkbox";
  toggle.setAttribute("role", "switch");
  toggle.disabled = true;
  toggleLabel.append(element("span", "field-label", "Attiva backup automatico"), toggle);
  const status = element("p", "empty-copy", "Verifica dello stato in corso…");
  status.setAttribute("role", "status");
  const date = element("p", "metric-detail");
  const pending = element("p", "metric-detail");
  const details = element("div", "automatic-backup-status");
  details.append(status, date, pending);
  const notice = element("p", "feature-note");
  const error = element("p", "form-error");
  error.setAttribute("role", "alert");
  const endpoint = button("Configura destinazione", "Configura destinazione webhook", "secondary-button");
  const password = button("Configura cifratura", "Configura cifratura del backup automatico", "secondary-button");
  const send = button("Esegui backup adesso", "Esegui backup adesso", "primary-button");
  const editor = element("div", "backup-panel");
  editor.hidden = true;
  let view;
  let busy = false;

  const act = async (action, publicError) => {
    if (busy) return;
    busy = true;
    error.textContent = "";
    renderState();
    try { await action(); }
    catch { error.textContent = publicError; }
    finally {
      busy = false;
      renderState();
    }
  };

  toggle.addEventListener("change", () => {
    const enabled = toggle.checked;
    void act(() => backup.setEnabled(enabled), "Impossibile aggiornare il backup automatico.");
  });

  endpoint.addEventListener("click", () => void act(async () => {
    const destination = inputField("URL HTTPS del webhook", "webhook-url", "url", "");
    destination.input.autocomplete = "off";
    destination.input.spellcheck = false;
    destination.input.autocapitalize = "none";
    destination.input.value = await backup.getDestination();
    showEditor([destination.wrapper], "Salva destinazione", () => backup.setDestination(destination.input.value),
      "Impossibile salvare la destinazione. Usa un URL HTTPS completo, senza credenziali integrate nell’indirizzo.");
    destination.input.focus();
  }, "Impossibile leggere la destinazione."));

  password.addEventListener("click", () => {
    const unlock = view?.status === "locked";
    const field = inputField("Password di cifratura", "webhook-password", "password", "Almeno 8 caratteri");
    field.input.minLength = 8;
    field.input.autocomplete = unlock ? "current-password" : "new-password";
    const repeat = inputField("Conferma password", "webhook-password-confirmation", "password", "");
    repeat.input.autocomplete = "new-password";
    showEditor(unlock ? [field.wrapper] : [field.wrapper, repeat.wrapper], unlock ? "Sblocca" : "Salva cifratura", async () => {
      if (!unlock && field.input.value !== repeat.input.value) {
        error.textContent = "Le password devono coincidere.";
        return false;
      }
      if (unlock) await backup.unlock(field.input.value);
      else await backup.setPassword(field.input.value);
    }, unlock ? "Impossibile sbloccare la cifratura. Verifica la password." : "Impossibile salvare la cifratura. Verifica che il browser supporti Web Crypto.");
    field.input.focus();
  });

  send.addEventListener("click", () => {
    if (!view?.canSend) return;
    const { confirmation } = view;
    if (confirmation && !window.confirm("Inviare una copia cifrata completa alla destinazione configurata? Il destinatario potrebbe sovrascrivere una copia precedente.")) return;
    void act(() => backup.sendNow(confirmation), "Impossibile avviare il backup.");
  });

  panel.append(toggleLabel, details, notice, endpoint, password, editor, send, error);

  function showEditor(fields, label, save, publicError) {
    error.textContent = "";
    const form = element("form", "backup-panel");
    const submit = button(label, label, "primary-button");
    submit.type = "submit";
    const cancel = button("Annulla", "Annulla configurazione backup automatico", "secondary-button");
    cancel.addEventListener("click", closeEditor);
    form.append(...fields, submit, cancel);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      submit.disabled = true;
      cancel.disabled = true;
      void act(async () => {
        try {
          if (await save() !== false) closeEditor();
        } finally {
          submit.disabled = false;
          cancel.disabled = false;
        }
      }, publicError);
    });
    editor.replaceChildren(form);
    editor.hidden = false;
  }

  function closeEditor() {
    editor.replaceChildren();
    editor.hidden = true;
  }

  function renderState() {
    if (!view) return;
    toggle.checked = Boolean(view.enabled);
    toggle.disabled = busy || view.status === "storage";
    status.textContent = STATUS_LABELS[view.status];
    date.textContent = view.lastAcceptedAt
      ? `Ultimo invio accettato: ${new Date(view.lastAcceptedAt).toLocaleString("it-IT", { dateStyle: "short", timeStyle: "short" })}`
      : "Ultimo invio accettato: —";
    pending.textContent = view.pending ? "Modifiche in attesa" : "Nessuna modifica in attesa";
    notice.textContent = view.sessionOnly
      ? "La chiave è disponibile solo nella sessione. Conserva la password per il ripristino."
      : "Conserva la password per ripristinare il backup.";
    endpoint.textContent = view.configured ? "Mostra o modifica destinazione" : "Configura destinazione";
    endpoint.setAttribute("aria-label", endpoint.textContent);
    password.textContent = view.status === "locked" ? "Sblocca cifratura" : view.hasPassword ? "Cambia password di cifratura" : "Configura cifratura";
    password.setAttribute("aria-label", password.textContent);
    endpoint.disabled = busy || view.status === "storage";
    password.disabled = busy || view.status === "storage";
    send.disabled = busy || !view.canSend;
    if (view.status === "storage") closeEditor();
  }

  send.disabled = true;
  endpoint.disabled = true;
  password.disabled = true;
  return { panel, subscribe: () => backup.subscribe((next) => {
    view = next;
    renderState();
  }) };
}
