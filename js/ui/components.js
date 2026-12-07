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
