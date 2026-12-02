import { CapitaleDatabase } from "./db/database.js";
import { WebhookBackup } from "./backup/webhook.js";
import { renderFatalError, renderShell } from "./ui/shell.js";

const root = document.querySelector("#app");

try {
  const database = await CapitaleDatabase.open();
  let channel;
  try { channel = new BroadcastChannel("capitale:webhook-backup"); }
  catch { /* Il lock e le revisioni restano condivisi attraverso il browser. */ }
  const webhookBackup = new WebhookBackup(database, { channel });
  const ready = renderShell(root, { database, webhookBackup });
  void ready.then((initialized) => { if (initialized) return webhookBackup.start(); });

  window.addEventListener("online", () => void wakeAfterInitialization());
  window.addEventListener("offline", () => void webhookBackup.refresh());
  window.addEventListener("pageshow", () => void wakeAfterInitialization());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void wakeAfterInitialization();
  });
  window.addEventListener("pagehide", (event) => {
    if (event.persisted) return;
    webhookBackup.stop();
    database.close();
  });
  async function wakeAfterInitialization() {
    if (await ready) await webhookBackup.wake();
  }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js").catch(() => {});
} catch (error) {
  renderFatalError(root, error);
}
