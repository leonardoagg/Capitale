export function element(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

export function button(text, label, className) {
  const node = element("button", className, text);
  node.type = "button";
  node.setAttribute("aria-label", label);
  return node;
}

export function modal(title, content, close, { native = false } = {}) {
  const overlay = element(native ? "dialog" : "section", "modal-overlay");
  overlay.setAttribute("role", "dialog");
  overlay.setAttribute("aria-modal", "true");
  overlay.setAttribute("aria-label", title);
  const panel = element("div", "modal-panel");
  const header = element("div", "modal-header");
  const closeButton = button("×", "Chiudi", "icon-button");
  closeButton.addEventListener("click", close);
  header.append(element("h2", "setting-title", title), closeButton);
  panel.append(header, content);
  overlay.append(panel);
  if (native) {
    overlay.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) close();
    });
  }
  return overlay;
}

export function editSheet(title, form, dismiss) {
  const submit = form.querySelector('[type="submit"]');
  const fields = element("div", "edit-fields");
  const actions = form.querySelector(".form-actions");
  const error = form.querySelector(".form-error");
  fields.append(...Array.from(form.children).filter((node) => node !== actions && node !== error));
  form.prepend(fields);
  const values = () => Array.from(fields.querySelectorAll("input,select"), (input) => input.value);
  const original = values();
  const close = () => {
    if (submit.disabled) return;
    if (values().some((value, index) => value !== original[index]) &&
        !window.confirm("Scartare le modifiche non salvate?")) return;
    dismiss();
  };
  const cancel = button("Annulla", "Annulla", "secondary-button");
  cancel.addEventListener("click", close);
  actions.prepend(cancel);
  const dialog = modal(title, form, close, { native: true });
  dialog.classList.add("action-sheet", "edit-sheet");
  dialog.querySelector(".modal-header button").autofocus = true;
  return dialog;
}

// Su iOS la tastiera riduce la parte visibile senza ridimensionare il layout.
export function fitEditSheet(dialog) {
  const viewport = window.visualViewport;
  if (!viewport) return;
  const resize = () => {
    if (viewport.scale !== 1) return;
    dialog.style.height = `${viewport.height}px`;
    dialog.style.top = `${viewport.offsetTop}px`;
  };
  resize();
  viewport.addEventListener("resize", resize);
  viewport.addEventListener("scroll", resize);
  return () => {
    viewport.removeEventListener("resize", resize);
    viewport.removeEventListener("scroll", resize);
  };
}

export function actionSheet(title, label, actions) {
  const trigger = button("•••", label, "action-sheet-trigger");
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.addEventListener("click", () => {
    const choices = element("div", "action-sheet-actions");
    const dismiss = () => {
      dialog.close();
      dialog.remove();
      trigger.focus({ preventScroll: true });
    };
    const dialog = modal(title, choices, dismiss, { native: true });
    dialog.classList.add("action-sheet");
    dialog.querySelector(".modal-header button").autofocus = true;
    for (const { label: actionLabel, run, danger } of actions) {
      const choice = button(actionLabel, actionLabel, danger ? "action-sheet-button danger-button" : "action-sheet-button");
      choice.addEventListener("click", () => {
        dismiss();
        run();
      });
      choices.append(choice);
    }
    trigger.after(dialog);
    dialog.showModal();
  });
  return trigger;
}
