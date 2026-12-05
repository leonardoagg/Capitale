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
