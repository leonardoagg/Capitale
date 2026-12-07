import { CapitaleDatabase } from "./db/database.js";
import { renderFatalError, renderShell } from "./ui/shell.js";
import { DEMO_DATABASE_NAME, seedDemoData } from "./demo/fixture.js";

const root = document.querySelector("#app");
try {
  const database = await CapitaleDatabase.open({ databaseName: DEMO_DATABASE_NAME });
  await seedDemoData(database);
  renderShell(root, { database, demo: true });
  window.addEventListener("pagehide", (event) => { if (!event.persisted) database.close(); });
} catch (error) { renderFatalError(root, error); }
