import { STORE } from "../db/schema.js";
import { ASSISTANT_SETTING, assistantEnabled, balanceAfterMovement, isAssistantAccount, movementFromBalanceEdit } from "../domain/account-movement-assistant.js";
import { formatEuro } from "../domain/money.js";
import { button, element, modal } from "./components.js";
import { icon } from "./graphics.js";

export function proposeMovementForBalanceEdit(state, previous, updated) {
  if (!assistantEnabled(state.settings)) return;
  const movement = movementFromBalanceEdit(previous, updated);
  if (movement) state.assistant = { step: "propose-movement", movement, previous, updated };
}

export function proposeBalanceForNewMovement(state, movement) {
  if (!assistantEnabled(state.settings)) return;
  const accounts = state.positions.filter(isAssistantAccount);
  if (accounts.length) state.assistant = { step: "propose-balance", movement, accounts };
}

function amountLabel(state, cents, signDisplay) {
  return state.amountsHidden ? "••••••" : formatEuro(cents, { signDisplay });
}

function figures(rows) {
  const list = element("dl", "position-facts");
  for (const [label, value, tone] of rows) list.append(element("dt", "", label), element("dd", tone, value));
  return list;
}

export function assistantDialog(state, render, { quickMovementForm, createId }) {
  const assistant = state.assistant;
  const { step, movement } = assistant;
  const income = movement.kind === "income";
  const label = income ? "entrata" : "uscita";
  const article = income ? "un’entrata" : "un’uscita";
  const amount = amountLabel(state, movement.amountCents);
  const tone = income ? "positive" : "negative";
  const dismiss = () => {
    if (assistant.busy || state.assistant !== assistant) return;
    state.assistant = null;
    render();
  };
  let title;
  let content;
  if (step === "enter-movement") {
    title = income ? "Registra entrata" : "Registra uscita";
    content = quickMovementForm(assistant, dismiss);
  } else if (step === "select-account") {
    title = "Seleziona conto";
    content = accountSelection(state, render, dismiss, createId);
  } else {
    const fromBalance = step === "propose-movement";
    title = fromBalance ? `Registra anche ${article}?` : "Aggiorna anche il saldo?";
    content = element("section", "backup-panel");
    const adjustment = income ? "aggiungere" : "sottrarre";
    const copy = fromBalance
      ? `Il saldo di ${assistant.updated.name} è ${income ? "aumentato" : "diminuito"}. Vuoi registrare la variazione nei movimenti mensili?`
      : `Hai registrato ${article}${state.amountsHidden ? "" : ` di ${amount}`}. Vuoi ${adjustment} questo importo ${income ? "a" : "da"} uno dei tuoi conti?`;
    content.append(element("p", "empty-copy", copy));
    if (fromBalance) {
      content.append(figures([
        ["Saldo precedente", amountLabel(state, assistant.previous.currentValueCents)],
        ["Nuovo saldo", amountLabel(state, assistant.updated.currentValueCents)],
        ["Variazione", amountLabel(state, income ? movement.amountCents : -movement.amountCents, "always"), tone]
      ]));
    }
    const actions = element("div", "form-actions");
    const decline = button("No, grazie", "No, grazie", "secondary-button");
    decline.autofocus = true;
    decline.addEventListener("click", dismiss);
    const acceptLabel = fromBalance ? `Registra ${label}` : "Seleziona conto";
    const accept = button(acceptLabel, acceptLabel, "primary-button");
    const message = element("p", "form-error assistant-message");
    message.setAttribute("role", "alert");
    accept.addEventListener("click", async () => {
      if (assistant.busy || state.assistant !== assistant) return;
      if (fromBalance) {
        assistant.step = "enter-movement";
        render();
        return;
      }
      assistant.busy = accept.disabled = decline.disabled = true;
      try {
        assistant.accounts = (await state.database.getAll(STORE.positions)).filter(isAssistantAccount);
        assistant.step = "select-account";
        assistant.busy = false;
        if (state.assistant === assistant) render();
      } catch {
        assistant.busy = accept.disabled = decline.disabled = false;
        message.textContent = "Il movimento è registrato. Non è stato possibile leggere i conti. Riprova.";
      }
    });
    actions.append(decline, accept);
    content.append(message, actions);
  }
  const dialog = modal(title, content, dismiss, { native: true });
  dialog.classList.add("assistant-dialog");
  return dialog;
}

function accountSelection(state, render, dismiss, createId) {
  const assistant = state.assistant;
  const { movement } = assistant;
  let selected = null;
  const form = element("form", "backup-panel");
  const accounts = element("fieldset", "assistant-accounts");
  const legend = element("legend", "field-label", "Conto da aggiornare");
  const preview = element("div", "assistant-preview");
  preview.setAttribute("aria-live", "polite");
  const message = element("p", "form-error assistant-message");
  message.setAttribute("role", "alert");
  const cancel = button("Annulla", "Annulla", "secondary-button");
  cancel.addEventListener("click", dismiss);
  const confirm = button("Conferma aggiornamento", "Conferma aggiornamento", "primary-button");
  confirm.type = "submit";
  const actions = element("div", "form-actions");
  actions.append(cancel, confirm);
  form.append(accounts, preview, message, actions);

  const updatePreview = () => {
    preview.replaceChildren();
    confirm.disabled = true;
    if (!selected) return;
    try {
      const { deltaCents, newValueCents } = balanceAfterMovement(selected.currentValueCents, movement);
      preview.append(figures([
        ["Saldo attuale", amountLabel(state, selected.currentValueCents)],
        [deltaCents < 0 ? "Uscita" : "Entrata", amountLabel(state, deltaCents, "always"), deltaCents < 0 ? "negative" : "positive"],
        ["Nuovo saldo", amountLabel(state, newValueCents)]
      ]));
      if (newValueCents < 0) {
        preview.append(element("p", "backup-warning", "Il nuovo saldo sarà negativo."));
      }
      confirm.disabled = false;
    } catch {
      preview.append(element("p", "form-error", "Il nuovo saldo supera l’intervallo degli importi consentiti."));
    }
  };

  const showAccounts = () => {
    accounts.replaceChildren(legend);
    for (const account of assistant.accounts) {
      const option = element("label", "assistant-account");
      const radio = element("input");
      radio.type = "radio";
      radio.name = "assistant-account";
      radio.value = account.id;
      radio.checked = selected?.id === account.id;
      radio.addEventListener("change", () => {
        selected = account;
        message.textContent = "";
        updatePreview();
      });
      const copy = element("span", "row-copy");
      copy.append(element("strong", "", account.name), element("small", "", account.type === "checking" ? "Conto corrente" : "Contanti"));
      option.append(radio, copy, element("span", "row-amount", amountLabel(state, account.currentValueCents)));
      accounts.append(option);
    }
    if (!assistant.accounts.length) accounts.append(element("p", "empty-copy", "Nessun conto compatibile disponibile."));
    updatePreview();
  };
  showAccounts();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!selected || confirm.disabled || assistant.busy || state.assistant !== assistant) return;
    assistant.busy = accounts.disabled = cancel.disabled = confirm.disabled = true;
    message.textContent = "";
    let result;
    try {
      result = await state.database.applyMovementToBalance({ expected: selected, movement, createId });
    } catch {
      message.textContent = "Non è stato possibile aggiornare il saldo. Il movimento resta registrato. Riprova.";
    } finally {
      assistant.busy = accounts.disabled = cancel.disabled = false;
    }
    if (result?.status === "saved") {
      if (state.assistant === assistant) state.assistant = null;
      await state.refreshAfterSave();
      return;
    }
    if (result?.status === "changed") {
      assistant.accounts = assistant.accounts.map((account) => account.id === result.account.id ? result.account : account);
      selected = result.account;
      message.textContent = "Il conto è cambiato. Controlla la nuova anteprima e conferma di nuovo.";
    }
    if (result?.status === "unavailable") {
      assistant.accounts = assistant.accounts.filter((account) => account.id !== selected.id);
      selected = null;
      message.textContent = "Il conto selezionato non è più disponibile. Il movimento resta registrato.";
    }
    if (result) {
      showAccounts();
      message.tabIndex = -1;
      message.focus({ preventScroll: true });
    } else {
      updatePreview();
      confirm.focus({ preventScroll: true });
    }
  });
  return form;
}

export function assistantPreference(state) {
  const row = element("div");
  const label = element("label", "preference-link preference-switch");
  const badge = element("span", "row-glyph");
  badge.append(icon("movements"));
  const copy = element("span", "row-copy");
  const title = element("strong", "", "Inserimento assistito tra conti e movimenti");
  title.id = "assistant-preference-title";
  const description = element("small", "", "Ti propone di registrare una variazione del saldo nei movimenti mensili o di aggiornare un conto quando registri un’entrata o un’uscita.");
  description.id = "assistant-preference-description";
  const toggle = element("input");
  toggle.type = "checkbox";
  toggle.setAttribute("role", "switch");
  toggle.setAttribute("aria-labelledby", title.id);
  toggle.setAttribute("aria-describedby", description.id);
  toggle.checked = assistantEnabled(state.settings);
  const error = element("p", "form-error assistant-message");
  error.setAttribute("role", "alert");
  copy.append(title, description);
  label.append(badge, copy, toggle);
  row.append(label, error);
  toggle.addEventListener("change", async () => {
    const setting = { key: ASSISTANT_SETTING, value: toggle.checked };
    toggle.disabled = true;
    error.textContent = "";
    try {
      await state.database.put(STORE.settings, setting);
      state.settings = [...state.settings.filter(({ key }) => key !== ASSISTANT_SETTING), setting];
    } catch {
      toggle.checked = assistantEnabled(state.settings);
      error.textContent = "Non è stato possibile salvare la preferenza. Riprova.";
    } finally {
      toggle.disabled = false;
    }
  });
  return row;
}
