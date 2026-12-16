import { icon, svgNode, timelineAxis, wealthPlotPoints } from "./graphics.js";
import { actionSheet, button, editSheet, element, fitEditSheet, modal } from "./components.js";
import { assistantDialog, assistantPreference, proposeBalanceForNewMovement, proposeMovementForBalanceEdit } from "./account-movement-assistant.js";
import { webhookPanel } from "./webhook-panel.js";
import { PLANNED_BEFORE_KEY, STORE } from "../db/schema.js";
import { defaultCivilDateForMonth, formatCivilDate, lastCivilDateOfMonth, shiftMonth, todayCivilDate } from "../domain/date.js";
import { isActiveMonth, monthlyWindow, nextMonthStart } from "../domain/monthly-consolidation.js";
import { formatEuro, formatEuroInput, parseEuroToCents } from "../domain/money.js";
import { assertMovement, assertPlannedMovement, assertPosition, assertRecurringPlannedMovement } from "../domain/validation.js";
import { matchesMovementCategory } from "../domain/account-movement-assistant.js";
import { calculateInvestmentAnalysis, calculateWealthAllocation, calculateWealthHistory, calculateWealthSummary, calculateWealthVariation, compareSnapshots, filterWealthHistory, latestSnapshotForDate, snapshotItemsFor, WEALTH_TYPE_LABELS } from "../domain/wealth.js";
import { annualBalances, calculateMonthlyBalancePeriod, calculateMonthlyHistory, calculateMonthlyProjection, calculateMonthlySummary, calculatePlannedMonthlySummary, monthlyBalanceYears } from "../domain/movements.js";
import { createBackup, createConsolidationBackup, restoreBackup, restoreNeedsSafetyCopy, validateBackup } from "../backup/backup.js";
import { decryptBackup, encryptBackup } from "../backup/crypto.js";
import { movementsCsv, plannedMovementsCsv, positionsCsv } from "../backup/csv.js";
import { createPinRecord, verifyPin } from "../security/pin.js";
import { getStorageProtectionStatus, requestStorageProtection, STORAGE_PROTECTION_STATUS } from "../storage/persistence.js";
import { APP_VERSION } from "../app-version.js";

const WEALTH_RANGE_OPTIONS = [["1m", "Ultimo mese"], ["3m", "Ultimi 3 mesi"], ["6m", "Ultimi 6 mesi"], ["1y", "Ultimo anno"], ["all", "Tutto lo storico"]];
const NAV_ITEMS = [["home", "Home"], ["wealth", "Patrimonio"], ["movements", "Movimenti"], ["analysis", "Analisi"]];
const RETENTION_NOTICE = "Il dettaglio dei movimenti resterà disponibile per il mese corrente e i due precedenti. Per i mesi più vecchi resteranno i totali mensili e la prima e l’ultima fotografia patrimoniale disponibile. I movimenti previsti scaduti saranno eliminati. Il dettaglio rimosso sarà recuperabile solo da una copia precedente al consolidamento.";

export function renderShell(root, { database, demo = false, webhookBackup, channel, now = () => new Date() }) {
  if (!database) return renderFatalError(root, new Error("Non è possibile inizializzare l’archivio locale su questo dispositivo."));
  const state = { demo, current: "home", amountsHidden: false, positions: [], snapshots: [], snapshotItems: [], movements: [], plannedMovements: [], recurringPlannedMovements: [], categories: [], viewingPositionId: null, editingRecurringTemplateId: null, editingSnapshotId: null, addingPosition: false, addingMovement: false, addingPlannedMovement: false, movementsTab: "registered", analysisSection: "wealth", balanceView: "chart", balancePeriod: "last1", balanceYear: null, investmentRange: "all", bulkWealthUpdate: false, historyPanel: false, categoriesPanel: false, recurringPlannedPanel: false, backupPanel: false, erasePanel: false, eraseConfirmed: false, pendingRestore: null, pinPanel: false, pinRecord: null, locked: false, ready: false, selectedMonth: todayCivilDate().slice(0, 7), wealthRange: "all", homeWealthRange: "all", storageProtection: null, database, webhookBackup };
  state.assistant = null;
  state.now = now;
  state.monthWindow = monthlyWindow(now());
  state.selectedMonth = state.monthWindow.currentMonth;
  state.monthlySummaries = new Map();
  state.maintenance = {};
  let editOrigin;
  let stopFitting;
  state.openEditor = (title, form, id) => {
    editOrigin = { id, scroll: window.scrollY };
    const dialog = editSheet(title, form, render);
    root.querySelector(".app").append(dialog);
    dialog.showModal();
    stopFitting = fitEditSheet(dialog);
  };
  const render = () => {
    stopFitting?.();
    stopFitting = null;
    state.unsubscribeWebhookPanel?.();
    state.unsubscribeWebhookPanel = null;
    const previousDialog = root.querySelector(".assistant-dialog[open], .edit-sheet[open]");
    previousDialog?.close();
    root.replaceChildren(createApp(state, render));
    const dialog = root.querySelector(".assistant-dialog");
    if (dialog) {
      dialog.showModal();
    } else if (editOrigin && !state.locked) {
      const trigger = [...root.querySelectorAll("[data-edit-id]")].find((item) => item.dataset.editId === editOrigin.id);
      window.scrollTo(0, editOrigin.scroll);
      (trigger ?? root.querySelector(".nav-item.is-active"))?.focus({ preventScroll: true });
      editOrigin = null;
    } else if (previousDialog && !state.locked) {
      const heading = root.querySelector("main h1");
      if (heading) {
        heading.tabIndex = -1;
        heading.focus({ preventScroll: true });
      }
    }
  };
  state.refreshPositions = async (afterLoad) => {
    const data = await database.exportData();
    Object.assign(state, data, { monthlySummaries: new Map(data.monthlySummaries.map((summary) => [summary.id, summary])) });
    afterLoad?.();
    render();
  };
  state.refreshAfterSave = async (afterLoad) => {
    try { await state.refreshPositions(afterLoad); }
    catch { renderFatalError(root, new Error("Il salvataggio è riuscito. Riapri Capitale per ricaricare i dati.")); }
  };
  let maintenanceJob;
  let monthTimer;
  const scheduleMonthCheck = () => {
    window.clearTimeout(monthTimer);
    if (document.hidden) return;
    const currentTime = now();
    const delay = Math.min(nextMonthStart(currentTime) - currentTime + 50, 2_147_483_647);
    monthTimer = window.setTimeout(wakeMonthlyMaintenance, delay);
  };
  state.maintainMonths = async ({ safetyCopy, reload = false } = {}) => {
    const currentTime = now();
    const previousWindow = state.monthWindow;
    const previousPending = state.maintenance.pending;
    const previousError = state.maintenanceError;
    state.monthWindow = monthlyWindow(currentTime);
    if (state.selectedMonth === previousWindow.currentMonth) state.selectedMonth = state.monthWindow.currentMonth;
    let created = [];
    try {
      state.maintenance = await database.consolidateMonthlyData({ safetyCopy });
      if (!safetyCopy) {
        created = await database.materializeRecurringPlannedMovements({ month: state.monthWindow.currentMonth, now: currentTime.toISOString(), createId });
      }
      state.maintenanceError = null;
    } catch (error) {
      if (safetyCopy) throw error;
      state.maintenanceError = "Verifica dell’archivio mensile non riuscita. Riprova riaprendo Capitale.";
    }
    if (state.ready && (reload || state.maintenance.changed || created.length || previousPending !== state.maintenance.pending ||
        previousWindow.currentMonth !== state.monthWindow.currentMonth || previousError !== state.maintenanceError)) {
      await state.refreshPositions();
    }
  };
  function wakeMonthlyMaintenance() {
    if (!state.ready || document.hidden) return;
    maintenanceJob ??= state.maintainMonths().catch(() => {
      state.maintenanceError = "Archivio mensile non aggiornato. Riprova riaprendo Capitale.";
      render();
    }).finally(() => { maintenanceJob = undefined; scheduleMonthCheck(); });
  }
  state.initialize = async () => {
    state.storageProtection = await getStorageProtectionStatus();
    state.pinRecord = await database.get(STORE.security, "pin");
    state.locked = Boolean(state.pinRecord);
    await state.maintainMonths();
    state.ready = true;
    await state.refreshPositions();
    scheduleMonthCheck();
  };
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) return wakeMonthlyMaintenance();
    window.clearTimeout(monthTimer);
    if (!state.pinRecord) return;
    state.locked = true;
    editOrigin = null;
    state.assistant = null;
    render();
  });
  window.addEventListener("pageshow", wakeMonthlyMaintenance);
  window.addEventListener("focus", wakeMonthlyMaintenance);
  window.addEventListener("pagehide", () => window.clearTimeout(monthTimer));
  channel?.addEventListener("message", ({ data }) => {
    if (!state.ready || !["consolidation", "restore"].includes(data)) return;
    void state.maintainMonths({ reload: true }).catch(() => wakeMonthlyMaintenance());
  });
  render();
  return state.initialize().then(() => true, (error) => {
    renderFatalError(root, error);
    return false;
  });
}

function createApp(state, render) {
  if (!state.ready) return pendingView("Capitale", "Verifica dell’archivio locale in corso.", "");
  if (state.locked) return lockView(state, render);
  const app = element("div", "app");
  const content = createContent(state, render);
  app.append(createHeader(state, render), content, createNavigation(state, render));
  if (state.assistant && !content.querySelector(".modal-overlay")) {
    app.append(assistantDialog(state, render, {
      quickMovementForm: (assistant, dismiss) => movementForm(state, null, { assistant, dismiss }),
      createId
    }));
  }
  return app;
}

function lockView(state, render) { const section = element("section", "empty-state"); const form = element("form", "position-form"); const pin = inputField("PIN", "unlock-pin", "password", "Inserisci il PIN"); pin.input.inputMode = "numeric"; const error = element("p", "form-error"); const submit = button("Sblocca", "Sblocca Capitale", "primary-button"); submit.type = "submit"; form.append(element("h1", "page-title", "Capitale bloccata"), element("p", "empty-copy", "Inserisci il PIN locale per continuare."), pin.wrapper, error, submit); form.addEventListener("submit", async (event) => { event.preventDefault(); if (await verifyPin(pin.input.value, state.pinRecord)) { state.locked = false; render(); } else error.textContent = "PIN non corretto."; }); section.append(form); return section; }

function openSettings(state, render) {
  state.settingsOrigin = { page: state.current, scroll: window.scrollY };
  state.current = "settings";
  render();
  window.scrollTo(0, 0);
  document.querySelector(".topbar-actions button")?.focus({ preventScroll: true });
}

function createHeader(state, render) {
  const header = element("header", "topbar");
  const title = element("div", "wordmark");
  const mark = element("span", "brand-mark");
  mark.setAttribute("aria-hidden", "true");
  mark.append(element("i"), element("i"), element("i"));
  title.append(mark, element("span", "", "Capitale"));
  if (state.demo) title.append(element("span", "demo-label", "Demo"));
  const actions = element("div", "topbar-actions");
  if (state.current !== "settings") {
    const privacy = button("", state.amountsHidden ? "Mostra importi" : "Nascondi importi", "icon-button");
    privacy.append(icon(state.amountsHidden ? "eyeOff" : "eye"));
    privacy.addEventListener("click", () => { state.amountsHidden = !state.amountsHidden; render(); });
    actions.append(privacy);
    const settings = button("", "Apri impostazioni", "icon-button");
    settings.append(icon("settings"));
    settings.addEventListener("click", () => openSettings(state, render));
    actions.append(settings);
  } else {
    const { page, scroll } = state.settingsOrigin;
    const label = NAV_ITEMS.find(([key]) => key === page)[1];
    const back = button("", page === "home" ? "Torna alla Home" : `Torna a ${label}`, "icon-button");
    back.append(icon("back"));
    back.addEventListener("click", () => {
      state.current = page;
      render();
      window.scrollTo(0, scroll);
      document.querySelector('[aria-label="Apri impostazioni"]')?.focus({ preventScroll: true });
    });
    actions.append(back);
  }
  header.append(title, actions);
  return header;
}

function createContent(state, render) {
  const main = element("main", `screen screen-${state.current}`);
  const views = { home: () => homeView(state, render), wealth: () => wealthView(state, render), movements: () => movementsView(state, render), analysis: () => analysisView(state, render), settings: () => settingsView(state, render) };
  main.append(views[state.current]());
  if (state.maintenanceError) main.append(element("p", "form-error", state.maintenanceError));
  return main;
}

function homeView(state, render) {
  const fragment = document.createDocumentFragment();
  const { currentMonth } = state.monthWindow;
  const consolidated = state.monthlySummaries.get(currentMonth);
  const monthly = calculateMonthlySummary(state.movements, currentMonth, consolidated);
  const planned = calculatePlannedMonthlySummary(state.plannedMovements, currentMonth);
  const summary = calculateWealthSummary(state.positions);
  const allHistory = calculateWealthHistory(state.snapshots, state.snapshotItems);
  const history = filterWealthHistory(allHistory, state.homeWealthRange);
  const latest = allHistory.at(-1);
  const variation = calculateWealthVariation(history);
  const active = state.positions.filter((position) => position.status !== "archived");

  const intro = element("header", "home-intro");
  const heading = element("div");
  heading.append(element("p", "edition-date", new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date())), element("h1", "page-title", "Panoramica"));
  const newMovement = button("Nuovo movimento", "Nuovo movimento", "primary-button quick-add");
  newMovement.prepend(icon("plus"));
  newMovement.addEventListener("click", () => {
    state.current = "movements";
    state.selectedMonth = currentMonth;
    state.movementsTab = "registered";
    state.addingMovement = true;
    render();
  });
  intro.append(heading);
  if (!consolidated) intro.append(newMovement);

  const wealth = element("section", "wealth-overview");
  const balance = element("div", "wealth-balance");
  const balanceLabel = element("h2", "overline", "Patrimonio totale");
  balance.append(balanceLabel);
  if (latest || active.length) {
    balance.append(element("strong", "balance-figure", hidden(state, formatEuro(summary.totalCents))));
  } else {
    balance.append(element("strong", "first-position-title", "Il tuo patrimonio inizia qui"));
  }
  if (variation) {
    const change = element("div", "snapshot-change");
    const amount = formatEuro(variation.differenceCents);
    const percent = variation.percent == null ? "" : ` · ${variation.percent.toLocaleString("it-IT", { maximumFractionDigits: 2 })}%`;
    change.append(element("span", variation.differenceCents < 0 ? "change-pill loss" : "change-pill", hidden(state, `${variation.differenceCents > 0 ? "+" : ""}${amount}${percent}`)), element("span", "", `dal ${formatCivilDate(variation.referenceDate)}`));
    balance.append(change);
  }
  if (!latest && !active.length) {
    const first = button("Aggiungi posizione", "Aggiungi posizione", "inline-link");
    first.append(icon("arrow"));
    first.addEventListener("click", () => { state.current = "wealth"; state.addingPosition = true; render(); });
    balance.append(first);
  }
  const projection = element("div", "wealth-projection");
  const delta = plannedWealthVariation(planned.netCents);
  projection.append(element("p", "projection-label", "Patrimonio previsto a fine mese"), element("strong", "", hidden(state, formatEuro(summary.totalCents + planned.netCents))), element("p", "projection-detail", `${hidden(state, delta.sign + formatEuro(delta.absoluteCents))} rispetto al patrimonio attuale`));
  balance.append(projection);
  wealth.append(balance, homeWealthChart(state, render, history));
  fragment.append(intro, wealth, homeComposition(state, active, summary, latest), homeMonth(state, monthly, currentMonth));

  const backup = state.settings.find((item) => item.key === "backup.lastExportPreparedAt")?.value;
  if (state.maintenance.pending || !backup || Date.now() - Date.parse(backup) >= 30 * 24 * 60 * 60 * 1000) {
    const notice = button("", "Apri backup e ripristino", "backup-reminder");
    const copy = state.maintenance.pending ? "Consolidamento mensile in attesa di una copia di sicurezza." :
      backup ? "Ultimo backup esportato almeno 30 giorni fa." : "Nessun backup esportato";
    notice.append(icon("safe"), element("span", "", copy), icon("arrow"));
    notice.addEventListener("click", () => { state.backupPanel = true; openSettings(state, render); });
    fragment.append(notice);
  }
  return fragment;
}

function homeComposition(state, active, summary, latest) {
  const card = element("section", "dashboard-card");
  card.append(element("h2", "dashboard-title", "Composizione del patrimonio"));
  const body = element("div", "composition-body");
  const ring = element("div", "composition-ring");
  const hasAllocation = summary.totalCents > 0 && active.every((position) => position.currentValueCents >= 0);
  if (hasAllocation) {
    ring.classList.add("has-allocation");
    ring.style.setProperty("--liquid-share", `${summary.liquidityCents / summary.totalCents * 100}%`);
  }
  const count = element("span", "ring-center");
  count.append(element("strong", "", String(active.length)), element("span", "", active.length === 1 ? "posizione" : "posizioni"));
  ring.append(count);
  const legend = element("div", "composition-legend");
  for (const [label, cents, detail, color] of [
    ["Liquidità", summary.liquidityCents, `Vincolata · ${hidden(state, formatEuro(summary.lockedDepositCents))}`, "var(--liquid)"],
    ["Investimenti", summary.investmentValueCents, `Capitale investito · ${hidden(state, formatEuro(summary.investedCapitalCents))}`, "var(--investment)"]
  ]) {
    const row = element("div", "composition-row");
    const name = element("span", "composition-name", label);
    name.prepend(colorSwatch(color));
    row.append(name, element("strong", "", hidden(state, formatEuro(cents))), element("small", "", detail));
    legend.append(row);
  }
  body.append(ring, legend);
  const foot = element("p", "dashboard-foot", latest ? `Ultima fotografia · ${formatCivilDate(latest.effectiveDate)}` : "Nessuna fotografia disponibile");
  foot.prepend(icon("calendar"));
  card.append(body, foot);
  if (!hasAllocation && active.length) card.append(element("p", "hint", "Quote non disponibili con valori negativi o totale nullo."));
  return card;
}

function homeMonth(state, monthly, month) {
  const card = element("section", "dashboard-card");
  const heading = element("div", "month-heading");
  heading.append(element("h2", "dashboard-title", "Movimenti del mese"), element("span", "month-tag", formatMonth(month)));
  card.append(heading);
  const rows = element("div", "monthly-rows");
  for (const [label, glyph, cents] of [["Entrate", "income", monthly.incomeCents], ["Uscite", "expense", monthly.expenseCents], ["Bilancio registrato", "balance", monthly.balanceCents]]) {
    const row = element("div", `cash-row cash-${glyph}`);
    const value = glyph === "expense" && cents ? -cents : cents;
    row.append(icon(glyph), element("span", "", label), element("strong", "", hidden(state, `${value > 0 ? "+" : ""}${formatEuro(value)}`)));
    rows.append(row);
  }
  card.append(rows);
  if (!monthly.byExpenseType) {
    card.append(element("p", "dashboard-foot", monthly.incomeCents === null ?
      "Mese consolidato · Sono disponibili solo fotografie patrimoniali." :
      "Mese consolidato · Dettaglio delle operazioni non disponibile."));
  } else if (monthly.expenseCents) {
    const breakdown = element("p", "dashboard-foot breakdown");
    for (const [key, label] of [["fixed", "Fisse"], ["variable", "Variabili"], ["extraordinary", "Straordinarie"]]) {
      breakdown.append(element("span", "", `${label} · ${hidden(state, formatEuro(monthly.byExpenseType[key]))}`));
    }
    card.append(breakdown);
  } else {
    card.append(element("p", "dashboard-foot", monthly.movements.length ? "Nessuna uscita registrata." : "Nessun movimento registrato."));
  }
  return card;
}

function homeWealthChart(state, render, history) {
  const chart = element("section", "history-panel");
  const header = element("div", "history-header");
  header.append(element("h2", "overline", "Andamento patrimoniale"));
  chart.append(header);
  if (!history.length) {
    chart.append(element("p", "chart-placeholder", "La prima fotografia apparirà qui quando aggiungerai una posizione."));
    return chart;
  }
  const filters = element("div", "history-filters");
  filters.setAttribute("role", "group");
  filters.setAttribute("aria-label", "Periodo dello storico");
  for (const [key, label, name] of [["1m", "1M", "1 mese"], ["3m", "3M", "3 mesi"], ["6m", "6M", "6 mesi"], ["1y", "1A", "1 anno"], ["all", "Tutto", "Tutto lo storico"]]) {
    const option = button(label, name, "range-button");
    option.setAttribute("aria-pressed", String(key === state.homeWealthRange));
    option.addEventListener("click", () => {
      state.homeWealthRange = key;
      render();
      document.querySelector(".range-button[aria-pressed=true]")?.focus({ preventScroll: true });
    });
    filters.append(option);
  }
  header.append(filters);
  const start = history[0], end = history.at(-1);
  const chartDescription = state.amountsHidden ? "Importi nascosti" : `Da ${formatEuro(start.totalCents)} a ${formatEuro(end.totalCents)}`;
  const plot = svgNode("svg", { viewBox: "0 0 400 106", preserveAspectRatio: "none", role: "img", "aria-label": `Andamento dal ${formatCivilDate(start.effectiveDate)} al ${formatCivilDate(end.effectiveDate)}. ${chartDescription}` });
  const points = wealthPlotPoints(history);
  for (const height of [13, 53, 93]) plot.append(svgNode("line", { x1: 5, x2: 395, y1: height, y2: height, class: "plot-guide" }));
  if (points.length > 1) {
    const defs = svgNode("defs");
    const gradient = svgNode("linearGradient", { id: "history-fill", x1: 0, x2: 0, y1: 0, y2: 1, gradientUnits: "objectBoundingBox" });
    gradient.append(svgNode("stop", { offset: 0, "stop-color": "#79e9b5", "stop-opacity": ".30" }), svgNode("stop", { offset: 1, "stop-color": "#79e9b5", "stop-opacity": ".015" }));
    defs.append(gradient);
    plot.append(defs);
    const trace = points.map(({ x, y }) => `${x},${y}`).join(" ");
    plot.append(svgNode("polygon", { points: `5,105 ${trace} 395,105`, fill: "url(#history-fill)" }), svgNode("polyline", { points: trace, class: "plot-line" }));
  }
  for (const { x, y } of points) plot.append(svgNode("circle", { cx: x, cy: y, r: 3, class: "plot-point" }));
  const dates = element("div", "range-dates");
  dates.append(element("span", "", formatCivilDate(start.effectiveDate)));
  if (start !== end) dates.append(element("span", "", formatCivilDate(end.effectiveDate)));
  chart.append(plot, dates);
  return chart;
}

function wealthView(state, render) {
  const fragment = document.createDocumentFragment();
  const active = state.positions.filter((position) => position.status !== "archived");
  const summary = calculateWealthSummary(active);
  const add = button("Aggiungi posizione", "Aggiungi posizione", "primary-button quick-add");
  add.prepend(icon("plus"));
  add.addEventListener("click", () => { state.addingPosition = true; render(); });
  const heading = element("header", "section-heading");
  heading.append(element("h1", "page-title", "Patrimonio"), add);

  const card = element("section", "portfolio-card");
  const balance = element("div", "portfolio-balance");
  balance.append(element("h2", "overline", "Totale attuale"), element("strong", "balance-figure", hidden(state, formatEuro(summary.totalCents))), element("p", "portfolio-caption", active.length === 1 ? "1 posizione attiva" : `${active.length} posizioni attive`));
  const split = element("div", "portfolio-split");
  split.append(metricCard("Liquidità", hidden(state, formatEuro(summary.liquidityCents))), metricCard("Investimenti", hidden(state, formatEuro(summary.investmentValueCents))));
  const toolbar = element("div", "portfolio-tools");
  const update = button("Aggiorna valori", "Aggiorna tutte le posizioni", "tool-button");
  update.prepend(icon("repeat"));
  update.disabled = !active.length;
  update.addEventListener("click", () => { state.bulkWealthUpdate = true; render(); });
  const history = button("Storico", "Apri storico patrimoniale", "tool-button");
  history.prepend(icon("calendar"));
  history.addEventListener("click", () => { state.historyPanel = true; render(); });
  toolbar.append(update, history);
  card.append(balance, split, toolbar);
  fragment.append(heading, card, positionList(state, render));
  if (state.addingPosition) fragment.append(modal("Aggiungi posizione", positionForm(state, null), () => { state.addingPosition = false; render(); })); if (state.bulkWealthUpdate) fragment.append(modal("Aggiorna patrimonio", bulkWealthForm(state, render), () => { state.bulkWealthUpdate = false; render(); })); if (state.historyPanel) fragment.append(modal("Storico patrimonio", wealthHistoryPanel(state, render), () => { state.historyPanel = false; state.editingSnapshotId = null; render(); })); if (state.viewingPositionId) { const position = state.positions.find((item) => item.id === state.viewingPositionId); if (position) fragment.append(modal(position.name, positionDetailPanel(state, position), () => { state.viewingPositionId = null; render(); })); }
  return fragment;
}

function wealthHistoryPanel(state, render) {
  const panel = element("section", "backup-panel");
  const snapshots = [...state.snapshots].sort(compareSnapshotsDescending);
  if (!snapshots.length) { panel.append(element("p", "empty-copy", "Nessuna fotografia patrimoniale registrata.")); return panel; }
  if (state.editingSnapshotId) {
    const snapshot = state.snapshots.find((item) => item.id === state.editingSnapshotId);
    if (snapshot && canEditMonth(state, snapshot.effectiveDate.slice(0, 7))) {
      panel.append(snapshotCorrectionForm(state, render, snapshot));
      return panel;
    }
  }
  panel.append(element("p", "empty-copy", "Le correzioni cambiano solo la fotografia selezionata. Eliminare una fotografia non modifica le posizioni attuali."));
  const list = element("section", "position-list");
  for (const snapshot of snapshots) {
    const items = state.snapshotItems.filter((item) => item.snapshotId === snapshot.id);
    const row = element("article", "position-row"); const copy = element("div"); const actions = element("div", "position-actions");
    copy.append(element("strong", "position-name", formatCivilDate(snapshot.effectiveDate)), element("p", "metric-detail", `${items.length} posizioni · ${hidden(state, formatEuro(items.reduce((sum, item) => sum + item.valueCents, 0)))}`));
    if (!canEditMonth(state, snapshot.effectiveDate.slice(0, 7))) {
      copy.append(element("p", "metric-detail", "Fotografia di sola lettura"));
      row.append(copy);
      list.append(row);
      continue;
    }
    const edit = button("Correggi", `Correggi fotografia del ${formatCivilDate(snapshot.effectiveDate)}`, "text-button");
    edit.addEventListener("click", () => { state.editingSnapshotId = snapshot.id; render(); });
    const remove = button("Elimina", `Elimina fotografia del ${formatCivilDate(snapshot.effectiveDate)}`, "text-button danger-button");
    remove.addEventListener("click", async () => { if (!window.confirm(`Eliminare la fotografia del ${formatCivilDate(snapshot.effectiveDate)}? Le posizioni attuali non saranno modificate.`)) return; await state.database.deleteWealthSnapshot(snapshot.id); await state.refreshPositions(); });
    actions.append(edit, remove); row.append(copy, actions); list.append(row);
  }
  panel.append(list); return panel;
}

function snapshotCorrectionForm(state, render, snapshot) {
  const form = element("form", "position-form");
  const items = state.snapshotItems.filter((item) => item.snapshotId === snapshot.id);
  const isLatest = state.snapshots.length && state.snapshots.slice().sort(compareSnapshotsDescending)[0].id === snapshot.id;
  form.append(element("p", "feature-note", isLatest ? "Questa è l'ultima fotografia: la correzione aggiornerà anche i valori correnti delle posizioni ancora attive." : "Questa è una fotografia storica: i valori correnti delle posizioni non saranno modificati."));
  const fields = items.map((item) => {
    const value = inputField(`${item.name} — valore (€)`, `snapshot-value-${item.id}`, "text", "0,00"); value.input.value = String(item.valueCents / 100).replace(".", ","); value.input.inputMode = "decimal";
    let capital = null;
    if (["etf", "bond"].includes(item.type)) { capital = inputField(`${item.name} — capitale investito (€)`, `snapshot-capital-${item.id}`, "text", "0,00"); capital.input.value = item.investedCapitalCents == null ? "" : String(item.investedCapitalCents / 100).replace(".", ","); capital.input.inputMode = "decimal"; }
    form.append(value.wrapper); if (capital) form.append(capital.wrapper); return { item, value, capital };
  });
  const error = element("p", "form-error"); error.setAttribute("role", "alert"); const save = button("Salva correzione", "Salva correzione dello storico", "primary-button"); save.type = "submit"; const cancel = button("Annulla", "Annulla correzione", "secondary-button"); cancel.addEventListener("click", () => { state.editingSnapshotId = null; render(); }); const actions = element("div", "form-actions"); actions.append(cancel, save); form.append(error, actions);
  form.addEventListener("submit", async (event) => {
    event.preventDefault(); error.textContent = ""; save.disabled = true;
    try {
      const now = new Date().toISOString();
      const snapshotItems = fields.map(({ item, value, capital }) => ({ ...item, valueCents: parseEuroToCents(value.input.value, { allowNegative: true }), investedCapitalCents: capital ? parseEuroToCents(capital.input.value) : item.investedCapitalCents ?? null }));
      const itemByPositionId = new Map(snapshotItems.map((item) => [item.positionId, item]));
      const positions = isLatest ? state.positions.filter((position) => position.status !== "archived" && itemByPositionId.has(position.id)).map((position) => {
        const item = itemByPositionId.get(position.id); return { ...position, currentValueCents: item.valueCents, investedCapitalCents: ["etf", "bond"].includes(position.type) ? item.investedCapitalCents : position.investedCapitalCents, valuedOn: snapshot.effectiveDate, updatedAt: now };
      }) : [];
      for (const position of positions) assertPosition(position);
      await state.database.updateWealthSnapshot({ snapshot: { ...snapshot, updatedAt: now }, snapshotItems, positions });
      state.editingSnapshotId = null; await state.refreshPositions();
    } catch (exception) { error.textContent = exception.message || "Non è stato possibile correggere la fotografia."; save.disabled = false; }
  });
  return form;
}

function positionList(state, render) {
  const list = element("section", "holdings");
  const active = state.positions.filter((position) => position.status !== "archived");
  if (!active.length) {
    list.append(element("p", "ledger-empty", "Nessuna posizione attiva. Aggiungi un conto o un investimento per iniziare."));
    return list;
  }
  for (const [label, types] of [["Liquidità", ["checking", "deposit", "cash"]], ["Investimenti", ["etf", "bond"]]]) {
    const positions = active.filter((position) => types.includes(position.type));
    if (!positions.length) continue;
    const group = element("section", "holding-group");
    group.append(element("h2", "dashboard-title", label));
    for (const position of positions) {
      const row = button("", `Dettagli ${position.name}`, "holding-row");
      const badge = element("span", `row-glyph tone-${position.type}`);
      badge.append(icon(position.type === "etf" ? "analysis" : position.type));
      const copy = element("span", "row-copy");
      copy.append(element("strong", "", position.name), element("small", "", [positionTypeLabel(position.type), position.institution].filter(Boolean).join(" · ")));
      const amount = hidden(state, formatEuro(position.currentValueCents));
      row.setAttribute("aria-description", `${copy.lastChild.textContent}. ${amount}`);
      row.append(badge, copy, element("strong", "row-amount", amount), icon("forward"));
      row.addEventListener("click", () => { state.viewingPositionId = position.id; render(); });
      row.dataset.editId = position.id;
      group.append(row);
    }
    list.append(group);
  }
  return list;
}

function positionDetailPanel(state, position) {
  const panel = element("section", "backup-panel");
  const values = [["Tipo", positionTypeLabel(position.type)], ["Valore attuale", hidden(state, formatEuro(position.currentValueCents))], ["Banca / broker", position.institution], ["ISIN", position.isin], ["Deposito", position.type === "deposit" ? position.depositType === "locked" ? "Vincolato" : "Libero" : null], ["Tasso informativo", position.interestRate], ["Capitale investito", ["etf", "bond"].includes(position.type) ? hidden(state, formatEuro(position.investedCapitalCents ?? 0)) : null], ["Cedola", position.coupon], ["Scadenza", position.maturityDate ? formatCivilDate(position.maturityDate) : null], ["Ultima rilevazione", position.valuedOn ? formatCivilDate(position.valuedOn) : null]];
  const info = element("dl", "position-facts");
  for (const [label, value] of values) {
    if (value != null && value !== "") info.append(element("dt", "", label), element("dd", "", value));
  }
  panel.append(info);
  const edit = button("Modifica posizione", `Modifica ${position.name}`, "primary-button");
  edit.addEventListener("click", () => {
    state.viewingPositionId = null;
    panel.closest(".modal-overlay").remove();
    state.openEditor("Modifica posizione", positionForm(state, position), position.id);
  });
  panel.append(edit);
  return panel;
}

function positionForm(state, editing = null) {
  const form = element("form", "position-form");
  const type = selectField("Tipo", "type", [["checking", "Conto corrente"], ["deposit", "Conto deposito"], ["etf", "ETF"], ["bond", "Obbligazione"], ["cash", "Contanti"]]);
  const name = inputField("Nome", "name", "text", "es. Conto principale");
  const institution = inputField("Banca / broker (facoltativo)", "institution", "text", "es. Banca locale"); institution.input.required = false;
  const isin = inputField("ISIN (facoltativo)", "isin", "text", "es. IE00..."); isin.input.required = false;
  const value = inputField("Valore attuale (€)", "value", "text", "0,00"); value.input.inputMode = "decimal";
  const capital = inputField("Capitale investito (€)", "capital", "text", "Solo ETF e obbligazioni"); capital.input.inputMode = "decimal";
  const deposit = selectField("Deposito", "depositType", [["free", "Libero"], ["locked", "Vincolato"]]);
  const interestRate = inputField("Tasso informativo (facoltativo)", "interestRate", "text", "es. 3,20%"); interestRate.input.required = false;
  const coupon = inputField("Cedola informativa (facoltativa)", "coupon", "text", "es. 3,50%"); coupon.input.required = false;
  const maturity = inputField("Scadenza (facoltativa)", "maturityDate", "date", ""); maturity.input.required = false;
  const error = element("p", "form-error"); error.setAttribute("role", "alert");
  const submit = button(editing ? "Salva modifiche" : "Aggiungi", editing ? "Salva modifiche" : "Aggiungi posizione", "primary-button");
  submit.type = "submit";
  const formActions = element("div", "form-actions");
  formActions.append(submit);
  if (editing) {
    value.wrapper.classList.add("edit-amount");
    form.append(value.wrapper, name.wrapper, type.wrapper, institution.wrapper, isin.wrapper);
  } else {
    form.append(type.wrapper, name.wrapper, institution.wrapper, isin.wrapper, value.wrapper);
  }
  form.append(capital.wrapper, deposit.wrapper, interestRate.wrapper, coupon.wrapper, maturity.wrapper);
  if (editing) {
    const manage = element("details", "position-management");
    manage.append(element("summary", "", "Altre azioni"));
    for (const [label, remove] of [["Archivia posizione", false], ["Cancella conto", true]]) {
      const action = button(label, label, remove ? "delete-button" : "secondary-button");
      action.addEventListener("click", async () => {
        if (submit.disabled || !window.confirm(remove ? "Sicuro di voler cancellare?" :
          "Archiviare questa posizione? Non conterà più nel patrimonio attuale, ma resterà nello storico.")) return;
        submit.disabled = true;
        try {
          const now = new Date().toISOString();
          const effectiveDate = todayCivilDate();
          const remaining = state.positions.filter((item) => item.status !== "archived" && item.id !== editing.id);
          const existing = latestSnapshotForDate(state.snapshots, effectiveDate);
          const id = existing?.id ?? createId();
          const update = {
            replaceSnapshotId: existing?.id ?? null,
            snapshot: { id, effectiveDate, createdAt: existing?.createdAt ?? now, updatedAt: now },
            snapshotItems: snapshotItemsFor(id, remaining, createId)
          };
          if (remove) await state.database.deleteWealthPosition({ positionId: editing.id, ...update });
          else {
            const archived = { ...editing, status: "archived", archivedAt: now, updatedAt: now };
            await state.database.saveWealthSnapshot({ positions: [archived], ...update });
          }
          await state.refreshAfterSave();
        } catch (exception) {
          error.textContent = exception.message || "Operazione non riuscita.";
          submit.disabled = false;
        }
      });
      manage.append(action);
    }
    form.append(manage);
  }
  form.append(error, formActions);
  const updateFields = () => { const investing = ["etf", "bond"].includes(type.input.value); const isDeposit = type.input.value === "deposit"; const isBond = type.input.value === "bond"; capital.wrapper.hidden = !investing; capital.input.required = investing; deposit.wrapper.hidden = !isDeposit; interestRate.wrapper.hidden = !isDeposit; isin.wrapper.hidden = !investing; coupon.wrapper.hidden = !isBond; maturity.wrapper.hidden = !(isDeposit || isBond); };
  type.input.addEventListener("change", updateFields);
  if (editing) { type.input.value = editing.type; name.input.value = editing.name; institution.input.value = editing.institution ?? ""; isin.input.value = editing.isin ?? ""; value.input.value = formatEuroInput(editing.currentValueCents); capital.input.value = editing.investedCapitalCents == null ? "" : formatEuroInput(editing.investedCapitalCents); deposit.input.value = editing.depositType ?? "free"; interestRate.input.value = editing.interestRate ?? ""; coupon.input.value = editing.coupon ?? ""; maturity.input.value = editing.maturityDate ?? ""; }
  updateFields();
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled) return;
    error.textContent = "";
    submit.disabled = true;
    let position;
    let previous;
    try {
      const currentValueCents = parseEuroToCents(value.input.value, { allowNegative: true });
      const investing = ["etf", "bond"].includes(type.input.value);
      const investedCapitalCents = investing ? parseEuroToCents(capital.input.value) : undefined;
      const now = new Date().toISOString();
      position = { id: editing?.id ?? createId(), type: type.input.value, name: name.input.value.trim(), status: "active", currentValueCents, createdAt: editing?.createdAt ?? now, updatedAt: now, valuedOn: todayCivilDate(new Date(now)) };
      if (institution.input.value.trim()) position.institution = institution.input.value.trim();
      if (type.input.value === "deposit") { position.depositType = deposit.input.value; if (interestRate.input.value.trim()) position.interestRate = interestRate.input.value.trim(); if (maturity.input.value) position.maturityDate = maturity.input.value; }
      if (investing) { position.investedCapitalCents = investedCapitalCents; if (isin.input.value.trim()) position.isin = isin.input.value.trim(); }
      if (type.input.value === "bond") { if (coupon.input.value.trim()) position.coupon = coupon.input.value.trim(); if (maturity.input.value) position.maturityDate = maturity.input.value; }
      previous = await state.database.saveCurrentPosition(position, { editing: Boolean(editing), createId });
    } catch (exception) {
      error.textContent = exception.cause instanceof TypeError ? exception.cause.message : exception.message || "Non è stato possibile salvare la posizione.";
      submit.disabled = false;
      return;
    }
    state.addingPosition = false;
    await state.refreshAfterSave(() => {
      if (editing) proposeMovementForBalanceEdit(state, previous, position);
    });
  });
  return form;
}

function bulkWealthForm(state, render) {
  const active = state.positions.filter((position) => position.status !== "archived");
  if (!active.length) return element("p", "empty-copy", "Aggiungi prima una posizione da aggiornare.");
  const form = element("form", "position-form");
  form.append(element("p", "feature-note", "I valori lasciati invariati vengono comunque inclusi nella fotografia di oggi."));
  const fields = active.map((position) => {
    const value = inputField(`${position.name} — valore (€)`, `value-${position.id}`, "text", "0,00"); value.input.value = String(position.currentValueCents / 100).replace(".", ","); value.input.inputMode = "decimal";
    let capital = null;
    if (["etf", "bond"].includes(position.type)) { capital = inputField(`${position.name} — capitale investito (€)`, `capital-${position.id}`, "text", "0,00"); capital.input.value = String((position.investedCapitalCents ?? 0) / 100).replace(".", ","); capital.input.inputMode = "decimal"; }
    form.append(value.wrapper); if (capital) form.append(capital.wrapper); return { position, value, capital };
  });
  const total = element("p", "metric-detail"); const error = element("p", "form-error"); const submit = button("Salva aggiornamento", "Salva aggiornamento patrimoniale", "primary-button"); submit.type = "submit";
  const preview = () => { try { total.textContent = `Nuovo totale: ${formatEuro(fields.reduce((sum, field) => sum + parseEuroToCents(field.value.input.value, { allowNegative: true }), 0))}`; } catch { total.textContent = "Inserisci importi validi per vedere il totale."; } };
  for (const field of fields) { field.value.input.addEventListener("input", preview); if (field.capital) field.capital.input.addEventListener("input", preview); } preview(); form.append(total, error, submit);
  form.addEventListener("submit", async (event) => { event.preventDefault(); error.textContent = ""; submit.disabled = true; try { const now = new Date().toISOString(); const positions = fields.map(({ position, value, capital }) => { const updated = { ...position, currentValueCents: parseEuroToCents(value.input.value, { allowNegative: true }), valuedOn: todayCivilDate(), updatedAt: now }; if (capital) updated.investedCapitalCents = parseEuroToCents(capital.input.value); assertPosition(updated); return updated; }); const effectiveDate = todayCivilDate(); const existingSnapshot = latestSnapshotForDate(state.snapshots, effectiveDate); const snapshotId = existingSnapshot?.id ?? createId(); await state.database.saveWealthSnapshot({ positions, replaceSnapshotId: existingSnapshot?.id ?? null, snapshot: { id: snapshotId, effectiveDate, createdAt: existingSnapshot?.createdAt ?? now, updatedAt: now }, snapshotItems: snapshotItemsFor(snapshotId, positions, createId) }); state.bulkWealthUpdate = false; await state.refreshPositions(); } catch (exception) { error.textContent = exception.message || "Non è stato possibile aggiornare il patrimonio."; submit.disabled = false; } });
  return form;
}
function movementsView(state, render) {
  const month = state.selectedMonth;
  const consolidated = state.monthlySummaries.get(month);
  const readOnly = !canEditMonth(state, month);
  const canPlan = !consolidated && month >= firstPlannedMonth(state);
  const hasFutureDetail = month > state.monthWindow.currentMonth && state.movements.some(({ date }) => date.startsWith(month));
  const isPlanned = canPlan && (state.movementsTab === "planned" || (month > state.monthWindow.currentMonth && !hasFutureDetail));
  const summary = isPlanned ? calculatePlannedMonthlySummary(state.plannedMovements, month) :
    calculateMonthlySummary(state.movements, month, consolidated);
  const fragment = document.createDocumentFragment();
  const heading = element("header", "section-heading");
  heading.append(element("h1", "page-title", "Movimenti"), monthSelector(state, render));
  const totals = element("section", `flow-card${isPlanned ? " flow-planned" : ""}`);
  const balance = element("div", "flow-balance");
  const cents = isPlanned ? summary.netCents : summary.balanceCents;
  balance.append(element("h2", "overline", isPlanned ? "Netto previsto" : "Bilancio registrato"), element("strong", "balance-figure", hidden(state, formatEuro(cents, { signDisplay: "exceptZero" }))));
  const sides = element("div", "flow-sides");
  for (const [label, amount, glyph] of [["Entrate", summary.incomeCents, "income"], ["Uscite", summary.expenseCents, "expense"]]) {
    const item = metricCard(isPlanned ? `${label} previste` : label, hidden(state, formatEuro(amount)));
    item.prepend(icon(glyph));
    sides.append(item);
  }
  totals.append(balance, sides);
  fragment.append(heading);
  if (canPlan && (!readOnly || hasFutureDetail)) {
    fragment.append(movementTabs(state, render, isPlanned));
  }
  fragment.append(totals);
  if (readOnly && !isPlanned) {
    let message = "Nessun movimento registrato. Il mese è di sola lettura.";
    if (consolidated) message = consolidated.incomeCents === undefined
      ? "Mese consolidato · Sono disponibili solo fotografie patrimoniali."
      : "Mese consolidato · Dettaglio delle operazioni non disponibile.";
    else if (summary.movements.length) message = "Mese di sola lettura · Sono visibili i totali registrati.";
    fragment.append(element("p", "feature-note", message));
    return fragment;
  }
  if (canPlan) {
    const projection = calculateMonthlyProjection(state.movements, state.plannedMovements, month);
    const projectedBalance = element("section", "projected-balance-card");
    const projectedValue = `${projection.projectedBalanceCents > 0 ? "+" : projection.projectedBalanceCents < 0 ? "−" : ""}${hidden(state, formatEuro(Math.abs(projection.projectedBalanceCents)))}`;
    projectedBalance.append(element("p", "card-label", "Bilancio previsto del mese"), element("strong", `projected-balance-value ${projection.projectedBalanceCents > 0 ? "positive" : projection.projectedBalanceCents < 0 ? "negative" : "neutral"}`, projectedValue), element("p", "projected-balance-detail", "Bilancio registrato + netto previsto"));
    fragment.append(projectedBalance);
  }
  const add = button(isPlanned ? "Nuovo previsto" : "Nuovo movimento", isPlanned ? "Nuovo movimento previsto" : "Nuovo movimento", "primary-button"); add.addEventListener("click", () => { if (isPlanned) state.addingPlannedMovement = true; else state.addingMovement = true; render(); });
  add.className = "primary-button quick-add";
  add.prepend(icon("plus"));
  const list = element("section", "movement-ledger");
  const listHeading = element("div", "ledger-heading");
  listHeading.append(element("h2", "dashboard-title", isPlanned ? "Previsti questo mese" : "Registrati questo mese"), add);
  list.append(listHeading);
  if (!summary.movements.length) list.append(element("p", "ledger-empty", isPlanned ? "Nessun movimento previsto." : "Nessun movimento registrato."));
  for (const movement of [...summary.movements].sort((left, right) => right.date.localeCompare(left.date))) {
    const row = element("article", `position-row ${isPlanned ? "planned-movement-row" : "registered-movement-row"}`); const copy = element("div"); const category = state.categories.find((item) => item.id === movement.categoryId);
    const details = movementListDetails(movement, category?.name);
    const context = element("p", "movement-context");
    if (details.showCategory) context.append(element("span", "movement-category", details.category));
    context.append(document.createTextNode(details.typeLabel));
    copy.append(element("strong", "position-name movement-title", details.title), context, element("p", "metric-detail", isPlanned ? `${formatCivilDate(movement.date)} · ${movement.recurringTemplateId ? "Ricorrente" : "Una tantum"}` : formatCivilDate(movement.date)));
    const actions = element("div", isPlanned ? "planned-row-actions" : "registered-row-actions");
    const editMovement = () => state.openEditor(isPlanned ? "Modifica previsto" : "Modifica movimento",
      movementForm(state, movement, { planned: isPlanned }), movement.id);
    const actionError = element("p", "form-error assistant-message");
    actionError.setAttribute("role", "alert");
    copy.append(actionError);
    const removeMovement = async () => {
      if (!window.confirm(`Cancellare definitivamente ${isPlanned ? "questo previsto" : "questo movimento"}?`)) return;
      more.disabled = true;
      actionError.textContent = "";
      try {
        await state.database.delete(isPlanned ? STORE.plannedMovements : STORE.movements, movement.id);
      } catch {
        more.disabled = false;
        actionError.textContent = "Non è stato possibile eliminare il movimento.";
        more.focus({ preventScroll: true });
        return;
      }
      await state.refreshAfterSave();
    };
    const moreActions = [];
    if (isPlanned) {
      moreActions.push({ label: "Modifica", run: editMovement });
      if (movement.recurringTemplateId) {
        moreActions.push({ label: "Modifica ricorrenza", run: () => {
          state.recurringPlannedPanel = true;
          state.editingRecurringTemplateId = movement.recurringTemplateId;
          openSettings(state, render);
        } });
      }
    }
    moreActions.push({ label: "Elimina", run: removeMovement, danger: true });
    const more = actionSheet(`Azioni per ${details.title}`, `Altre azioni per ${details.title}`, moreActions);
    const value = element("strong", `position-value ${movement.kind === "expense" ? "negative" : "positive"}`, `${movement.kind === "expense" ? "−" : "+"}${hidden(state, formatEuro(movement.amountCents))}`);
    actions.append(value);
    if (!isPlanned) {
      const edit = button("Modifica", `Modifica movimento ${category?.name ?? ""}`, "registered-edit-button");
      edit.dataset.editId = movement.id;
      edit.addEventListener("click", editMovement);
      actions.append(edit);
    } else if (!readOnly) {
      const register = button("Registra", "Registra movimento previsto", "register-planned-button");
      register.addEventListener("click", async () => {
        if (register.disabled || !window.confirm("Registrare questo movimento? Sarà rimosso soltanto dalla lista dei previsti.")) return;
        register.disabled = true;
        actionError.textContent = "";
        let registered;
        try {
          registered = await state.database.registerPlannedMovement({ plannedId: movement.id, movementId: createId() });
        } catch {
          register.disabled = false;
          actionError.textContent = "Non è stato possibile registrare il movimento previsto.";
          return;
        }
        await state.refreshAfterSave(() => proposeBalanceForNewMovement(state, registered));
      });
      actions.append(register);
    }
    if (isPlanned) more.dataset.editId = movement.id;
    actions.append(more);
    row.append(copy, actions); list.append(row);
  }
  fragment.append(list); if (state.addingMovement) fragment.append(modal("Nuovo movimento", movementForm(state, null), () => { state.addingMovement = false; render(); })); if (state.addingPlannedMovement) fragment.append(modal("Nuovo previsto", movementForm(state, null, { planned: true }), () => { state.addingPlannedMovement = false; render(); })); return fragment;
}

export function movementListDetails(movement, categoryName) {
  const category = categoryName ?? "Categoria archiviata";
  const description = typeof movement.description === "string" ? movement.description.trim() : "";
  const typeLabel = movement.kind === "income" ? "Entrata" : ({ fixed: "Fissa", variable: "Variabile", extraordinary: "Straordinaria" }[movement.expenseType] ?? "Uscita");
  return { title: description || category, category, typeLabel, showCategory: Boolean(description) };
}

export function plannedWealthVariation(netCents) {
  if (!Number.isSafeInteger(netCents)) throw new TypeError("Netto previsto non valido.");
  return { absoluteCents: Math.abs(netCents), sign: netCents > 0 ? "+" : netCents < 0 ? "−" : "", tone: netCents > 0 ? "positive" : netCents < 0 ? "negative" : "neutral" };
}

function canEditMonth(state, month) {
  return isActiveMonth(month, state.monthWindow) && !state.monthlySummaries.has(month);
}

function firstPlannedMonth(state) {
  const cutoff = state.settings.find(({ key }) => key === PLANNED_BEFORE_KEY)?.value ?? "";
  const { currentMonth } = state.monthWindow;
  return cutoff > currentMonth ? cutoff : currentMonth;
}

function movementTabs(state, render, isPlanned) {
  const tabs = element("div", "movement-tabs"); tabs.setAttribute("role", "tablist");
  for (const [id, label] of [["registered", "Registrati"], ["planned", "Previsti"]]) { const selected = (id === "planned") === isPlanned; const tab = button(label, `Mostra movimenti ${label.toLowerCase()}`, `movement-tab${selected ? " is-active" : ""}`); tab.setAttribute("role", "tab"); tab.setAttribute("aria-selected", String(selected)); tab.addEventListener("click", () => { state.movementsTab = id; render(); }); tabs.append(tab); }
  return tabs;
}

function monthSelector(state, render, { analysis = false } = {}) {
  const month = analysis ? state.analysisMonth : state.selectedMonth;
  const selector = element("div", "month-selector"); const previous = button("‹", "Mese precedente", "icon-button"); const next = button("›", "Mese successivo", "icon-button"); const label = element("strong", "month-label", formatMonth(month));
  if (analysis) {
    previous.disabled = month <= state.monthWindow.firstActiveMonth;
    next.disabled = month >= state.monthWindow.currentMonth;
  }
  const select = (offset) => {
    if (analysis) state.analysisMonth = shiftMonth(month, offset);
    else {
      state.selectedMonth = shiftMonth(month, offset);
      state.addingMovement = false;
      state.addingPlannedMovement = false;
    }
    render();
  };
  previous.addEventListener("click", () => select(-1));
  next.addEventListener("click", () => select(1));
  selector.append(previous, label, next);
  return selector;
}

function movementForm(state, editing = null, { planned = false, assistant, dismiss } = {}) {
  const form = element("form", "position-form");
  const kind = selectField("Tipo", "kind", [["expense", "Uscita"], ["income", "Entrata"]]);
  const expenseType = selectField("Tipologia di spesa", "expenseType", [["fixed", "Fissa"], ["variable", "Variabile"], ["extraordinary", "Straordinaria"]]);
  const category = selectField("Categoria", "category", []);
  const amount = inputField("Importo (€)", "amount", "text", "0,00");
  amount.input.inputMode = "decimal";
  const date = inputField("Data", "date", "date", "");
  const { currentMonth, firstActiveMonth } = state.monthWindow;
  date.input.min = `${planned ? firstPlannedMonth(state) : firstActiveMonth}-01`;
  if (!planned) date.input.max = lastCivilDateOfMonth(currentMonth);
  date.input.value = assistant ? todayCivilDate(state.now()) : defaultCivilDateForMonth(state.selectedMonth, state.now());
  const description = inputField("Descrizione (facoltativa)", "description", "text", "");
  description.input.required = false;
  const error = element("p", "form-error");
  error.setAttribute("role", "alert");
  const submitLabel = editing ? "Salva modifiche" : "Salva movimento";
  const submit = button(submitLabel, submitLabel, "primary-button");
  submit.type = "submit";
  const selectedKind = () => assistant?.movement.kind ?? kind.input.value;
  const updateCategories = () => {
    const isExpense = selectedKind() === "expense";
    expenseType.wrapper.hidden = !isExpense;
    expenseType.input.required = isExpense;
    category.input.replaceChildren();
    const available = state.categories.filter((item) => matchesMovementCategory(item, {
      kind: selectedKind(), expenseType: expenseType.input.value
    }));
    for (const item of available) {
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = item.name;
      category.input.append(option);
    }
    if (assistant) {
      submit.disabled = !available.length;
      error.textContent = available.length ? "" : "Nessuna categoria attiva per questa tipologia.";
    }
  };
  kind.input.addEventListener("change", updateCategories);
  expenseType.input.addEventListener("change", updateCategories);
  if (editing) {
    kind.input.value = editing.kind;
    expenseType.input.value = editing.expenseType ?? "fixed";
    amount.input.value = formatEuroInput(editing.amountCents);
    date.input.value = editing.date;
    description.input.value = editing.description ?? "";
  }
  updateCategories();
  if (editing) category.input.value = editing.categoryId;
  const formActions = element("div", "form-actions");
  if (assistant) {
    const cancel = button("Annulla", "Annulla", "secondary-button");
    cancel.addEventListener("click", dismiss);
    formActions.append(cancel);
  }
  formActions.append(submit);
  if (assistant) {
    const income = selectedKind() === "income";
    form.append(
      element("strong", income ? "positive" : "negative", `${income ? "Entrata" : "Uscita"} · ${hidden(state, formatEuro(assistant.movement.amountCents))}`),
      element("p", "feature-note", "Il saldo del conto è già stato aggiornato."),
      expenseType.wrapper, category.wrapper
    );
  } else if (editing) {
    amount.wrapper.classList.add("edit-amount");
    const types = element("div", "edit-types");
    types.append(kind.wrapper, expenseType.wrapper);
    form.append(amount.wrapper, types, category.wrapper);
  } else {
    form.append(kind.wrapper, expenseType.wrapper, category.wrapper, amount.wrapper);
  }
  form.append(date.wrapper, description.wrapper, error, formActions);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (submit.disabled || (assistant && (assistant.busy || state.assistant !== assistant))) return;
    error.textContent = "";
    submit.disabled = true;
    if (assistant) assistant.busy = true;
    const now = new Date().toISOString();
    const movement = {
      id: editing?.id ?? createId(),
      kind: selectedKind(),
      amountCents: assistant?.movement.amountCents ?? parseEuroToCents(amount.input.value),
      categoryId: category.input.value,
      date: date.input.value,
      description: description.input.value.trim() || undefined,
      createdAt: editing?.createdAt ?? now,
      updatedAt: now
    };
    if (editing?.recurringTemplateId) {
      Object.assign(movement, {
        recurringTemplateId: editing.recurringTemplateId,
        recurrenceMonth: editing.recurrenceMonth,
        occurrenceKey: editing.occurrenceKey
      });
    }
    if (movement.kind === "expense") movement.expenseType = expenseType.input.value;
    try {
      if (planned ? movement.date.slice(0, 7) < firstPlannedMonth(state) : !canEditMonth(state, movement.date.slice(0, 7))) {
        throw new Error("Seleziona una data disponibile per la registrazione.");
      }
      if (assistant) {
        await state.database.addAssistedMovement(movement);
      } else {
        if (planned) assertPlannedMovement(movement);
        else assertMovement(movement);
        await state.database.put(planned ? STORE.plannedMovements : STORE.movements, movement);
      }
    } catch (exception) {
      error.textContent = assistant
        ? `Il saldo è già aggiornato. ${exception.message || "Non è stato possibile salvare il movimento."}`
        : exception.message || "Non è stato possibile salvare il movimento.";
      if (assistant) assistant.busy = false;
      submit.disabled = false;
      return;
    }
    if (assistant && state.assistant === assistant) state.assistant = null;
    state.addingMovement = false;
    state.addingPlannedMovement = false;
    await state.refreshAfterSave(() => {
      if (!planned && !editing && !assistant) proposeBalanceForNewMovement(state, movement);
    });
  });
  return form;
}

function analysisView(state, render) {
  const section = element("section", "settings-list");
  section.className = "analysis-layout";
  section.append(element("h1", "page-title", "Analisi"));
  const controls = element("div", "analysis-switch");
  controls.setAttribute("role", "group");
  controls.setAttribute("aria-label", "Ambito delle analisi");
  for (const [key, label] of [["wealth", "Patrimonio"], ["movements", "Movimenti"]]) {
    const choice = button(label, `Analisi ${label.toLowerCase()}`, "analysis-choice");
    choice.prepend(icon(key));
    choice.setAttribute("aria-pressed", String(key === state.analysisSection));
    choice.addEventListener("click", () => {
      state.analysisSection = key;
      render();
      document.querySelector(".analysis-choice[aria-pressed=true]")?.focus({ preventScroll: true });
    });
    controls.append(choice);
  }
  section.append(controls);
  if (state.analysisSection === "movements") {
    if (!isActiveMonth(state.analysisMonth, state.monthWindow)) state.analysisMonth = state.monthWindow.currentMonth;
    const expenses = expenseBreakdownAnalysisCard(state);
    expenses.prepend(monthSelector(state, render, { analysis: true }));
    section.append(movementAnalysisCard(state), expenses);
    return section;
  }
  const allHistory = calculateWealthHistory(state.snapshots, state.snapshotItems);
  const history = filterWealthHistory(allHistory, state.wealthRange);
  if (!allHistory.length) {
    section.append(element("p", "empty-copy", "Nessuna fotografia patrimoniale disponibile."), investmentAnalysisCard(state));
    return section;
  }
  const range = selectField("Periodo", "wealth-range", WEALTH_RANGE_OPTIONS); range.input.value = state.wealthRange; range.input.addEventListener("change", () => { state.wealthRange = range.input.value; render(); });
  if (!history.length) { section.append(element("p", "empty-copy", "Nessuna fotografia nel periodo selezionato.")); return section; }

  const card = element("section", "chart-card");
  card.classList.add("featured-chart");
  const chartHeading = element("div", "chart-heading");
  chartHeading.append(element("h2", "dashboard-title", "Andamento patrimonio"), range.wrapper);
  card.append(chartHeading, element("strong", "chart-figure", hidden(state, formatEuro(history.at(-1).totalCents))));
  const svg = svgNode("svg", { viewBox: "0 0 360 146", role: "img", "aria-label": "Grafico dell'andamento del patrimonio nel tempo" });
  const values = history.map((item) => item.totalCents);
  const min = Math.min(...values), max = Math.max(...values);
  const padding = Math.max((max - min) * .1, 100);
  const low = min - padding, high = max + padding;
  const ticks = timelineAxis(history.map((point) => point.effectiveDate), 85, 351);
  const y = (value) => 112 - (value - low) / (high - low) * 92;

  for (const value of [low, (low + high) / 2, high]) {
    const label = svgNode("text", { x: 77, y: y(value) + 4, "text-anchor": "end", class: "chart-label" });
    label.textContent = hidden(state, formatEuro(Math.round(value)));
    svg.append(svgNode("line", { x1: 85, x2: 351, y1: y(value), y2: y(value), class: "chart-grid" }), label);
  }
  const points = history.map((item, index) => `${ticks[index].x},${y(item.totalCents)}`).join(" ");
  svg.append(svgNode("polyline", { points, class: "plot-line" }));
  for (const [index, point] of history.entries()) {
    const { x, labelled } = ticks[index];
    svg.append(svgNode("circle", { cx: x, cy: y(point.totalCents), r: 3.2, class: "plot-point" }));
    if (labelled) {
      const anchor = history.length === 1 ? "middle" : index === 0 ? "start" : index === history.length - 1 ? "end" : "middle";
      const label = svgNode("text", { x, y: 138, "text-anchor": anchor, class: "chart-label" });
      label.textContent = shortChartDate(point.effectiveDate);
      svg.append(label);
    }
  }
  card.append(svg, element("p", "metric-detail", state.amountsHidden ? "Importi nascosti" : `Da ${formatEuro(history[0].totalCents)} a ${formatEuro(history.at(-1).totalCents)}`));
  section.append(card, allocationAnalysisCard(state), investmentAnalysisCard(state)); return section;
}

function allocationAnalysisCard(state) {
  const card = element("section", "chart-card"); card.append(element("h2", "setting-title", "Distribuzione patrimoniale"));
  const allocation = calculateWealthAllocation(state.positions);
  if (!allocation) { card.append(element("p", "empty-copy", "La ripartizione non è significativa con patrimonio nullo o posizioni negative.")); return card; }
  const colors = { checking: "#7299EA", deposit: "#E3B66F", cash: "#69D6A5", etf: "#A78BDF", bond: "#F07878" }; const total = allocation.reduce((sum, item) => sum + item.valueCents, 0);
  const layout = element("div", "allocation-layout"); const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"); svg.setAttribute("viewBox", "0 0 180 180"); svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "Ripartizione del patrimonio per tipologia");
  const title = document.createElementNS("http://www.w3.org/2000/svg", "title"); title.textContent = "Distribuzione patrimoniale"; svg.append(title);
  const circumference = 2 * Math.PI * 58; let offset = 0;
  for (const item of allocation) { const segment = document.createElementNS("http://www.w3.org/2000/svg", "circle"); const length = circumference * item.percent / 100; segment.setAttribute("cx", "90"); segment.setAttribute("cy", "90"); segment.setAttribute("r", "58"); segment.setAttribute("fill", "none"); segment.setAttribute("stroke", colors[item.type]); segment.setAttribute("stroke-width", "23"); segment.setAttribute("stroke-linecap", "butt"); segment.setAttribute("stroke-dasharray", `${Math.max(length - 2, 0)} ${circumference - Math.max(length - 2, 0)}`); segment.setAttribute("stroke-dashoffset", String(-offset)); segment.setAttribute("transform", "rotate(-90 90 90)"); svg.append(segment); offset += length; }
  const center = document.createElementNS("http://www.w3.org/2000/svg", "text"); center.setAttribute("x", "90"); center.setAttribute("y", "86"); center.setAttribute("text-anchor", "middle"); center.setAttribute("class", "donut-value"); center.textContent = state.amountsHidden ? "••••" : formatEuro(total); const centerLabel = document.createElementNS("http://www.w3.org/2000/svg", "text"); centerLabel.setAttribute("x", "90"); centerLabel.setAttribute("y", "105"); centerLabel.setAttribute("text-anchor", "middle"); centerLabel.setAttribute("class", "donut-label"); centerLabel.textContent = "Totale attivo"; svg.append(center, centerLabel);
  const legend = element("div", "allocation-legend"); for (const item of allocation.sort((left, right) => right.valueCents - left.valueCents)) { const row = element("div", "allocation-row"); const name = element("span", "allocation-name", WEALTH_TYPE_LABELS[item.type]); name.prepend(colorSwatch(colors[item.type])); const value = element("span", "allocation-value", state.amountsHidden ? "••••" : `${formatEuro(item.valueCents)} · ${item.percent.toLocaleString("it-IT", { maximumFractionDigits: 1 })}%`); row.append(name, value); legend.append(row); }
  layout.append(svg, legend); card.append(layout, element("p", "metric-detail", "Ripartizione sui valori attuali delle posizioni attive.")); return card;
}

function investmentAnalysisCard(state) {
  const card = element("section", "chart-card");
  const heading = element("div", "chart-heading");
  const range = selectField("Periodo", "investment-range", WEALTH_RANGE_OPTIONS);
  range.input.setAttribute("aria-label", "Periodo dell’andamento investimenti");
  range.input.value = state.investmentRange;
  heading.append(element("h2", "setting-title", "Andamento investimenti"), range.wrapper);
  const content = element("div");
  card.append(heading, content);

  const update = () => {
    const { history, current, period, hasInvestmentHistory } = calculateInvestmentAnalysis(state.snapshots, state.snapshotItems, state.investmentRange);
    if (!hasInvestmentHistory) {
      content.replaceChildren(element("p", "empty-copy", "Nessun investimento presente nelle fotografie disponibili."));
      return;
    }
    const summary = element("div", "investment-summary");
    summary.append(investmentMetric("Valore attuale", state, current.valueCents),
      investmentMetric("Capitale investito", state, current.investedCapitalCents),
      investmentMetric("Plus/minus non realizzata", state, current.gainCents, current.gainPercent));
    content.replaceChildren(summary);
    if (!history.length) {
      content.append(element("p", "metric-detail", "Nessuna fotografia con investimenti nel periodo selezionato."));
      return;
    }
    appendInvestmentPlot(content, state, history, period);
  };
  range.input.addEventListener("change", () => { state.investmentRange = range.input.value; update(); });
  update();
  return card;
}

function appendInvestmentPlot(content, state, history, performance) {
  const values = history.flatMap((item) => [item.valueCents, item.investedCapitalCents]);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const pad = Math.max((max - min) * .12, 100);
  const low = min - pad;
  const high = max + pad;
  const plotLeft = 88;
  const plotRight = 418;
  const ticks = timelineAxis(history.map((item) => item.effectiveDate), plotLeft, plotRight);
  const y = (value) => 158 - (value - low) * 112 / (high - low);
  const svg = svgNode("svg", {
    viewBox: "0 0 440 214", role: "img",
    "aria-label": "Confronto fra valore attuale degli investimenti e capitale investito nel tempo"
  });
  for (const value of [low, (low + high) / 2, high]) {
    const position = y(value);
    const grid = svgNode("line", { x1: plotLeft, x2: plotRight, y1: position, y2: position, class: "chart-grid" });
    const label = svgNode("text", { x: plotLeft - 10, y: position + 4, "text-anchor": "end", class: "chart-label" });
    label.textContent = hidden(state, formatEuro(Math.round(value)));
    svg.append(grid, label);
  }
  for (const [key, color, pointClass] of [["valueCents", "#A78BDF", "investment-value-dot"], ["investedCapitalCents", "#E3B66F", "investment-capital-dot"]]) {
    if (history.length > 1) {
      svg.append(svgNode("polyline", { points: history.map((item, index) => `${ticks[index].x},${y(item[key])}`).join(" "), fill: "none", stroke: color, "stroke-width": 3 }));
    }
    for (const [index, item] of history.entries()) {
      svg.append(svgNode("circle", { cx: ticks[index].x, cy: y(item[key]), r: 3.5, class: pointClass }));
    }
  }
  for (const [index, item] of history.entries()) {
    const { x, labelled } = ticks[index];
    if (!labelled) continue;
    const anchor = history.length === 1 ? "middle" : index === 0 ? "start" : index === history.length - 1 ? "end" : "middle";
    const label = svgNode("text", { x, y: 184, "text-anchor": anchor, class: "chart-label" });
    label.textContent = shortChartDate(item.effectiveDate);
    svg.append(label);
  }
  const legend = element("p", "chart-legend"); legend.append(colorSwatch("#A78BDF"), document.createTextNode(" Valore attuale  "), colorSwatch("#E3B66F"), document.createTextNode(" Capitale investito"));
  const period = performance.periodChangeCents == null ? "Una sola fotografia disponibile nel periodo." :
    `Variazione del valore nel periodo ${formatEuro(performance.periodChangeCents, { signDisplay: "exceptZero" })} rispetto al ${formatCivilDate(performance.referenceDate)}.`;
  content.append(svg, legend, element("p", "metric-detail", state.amountsHidden ? "Importi nascosti" : period));
}

const BALANCE_MONTHS = ["Gen", "Feb", "Mar", "Apr", "Mag", "Giu", "Lug", "Ago", "Set", "Ott", "Nov", "Dic"];
const BALANCE_PLOT_HEIGHT = 156;

function movementAnalysisCard(state) {
  const history = calculateMonthlyHistory(state.movements, state.monthlySummaries.values());
  const { currentMonth } = state.monthWindow;
  const years = monthlyBalanceYears(history, currentMonth);
  const card = element("section", "chart-card balance-card");
  const heading = element("div", "chart-heading");
  const range = selectField("Periodo", "balance-period", [
    ["last1", "Ultimo anno"], ["last2", "Ultimi 2 anni"], ["last3", "Ultimi 3 anni"],
    ["all", "Tutto il periodo"], ["year", "Seleziona anno"]
  ]);
  const year = selectField("Anno", "balance-year", years.map((value) => [value, value]));
  range.input.value = state.balancePeriod;
  year.input.value = years.includes(state.balanceYear) ? state.balanceYear : years[0];
  const filters = element("div", "balance-filters");
  filters.append(range.wrapper, year.wrapper);
  heading.append(element("h2", "setting-title", "Bilancio mensile"), filters);
  const content = element("div", "balance-content");
  const toggle = element("div", "balance-switch");
  toggle.setAttribute("role", "group");
  toggle.setAttribute("aria-label", "Visualizzazione del bilancio");
  for (const [view, label, glyph] of [["chart", "Grafico", "analysis"], ["table", "Tabella", "table"]]) {
    const choice = button(label, label, "balance-choice");
    choice.prepend(icon(glyph));
    choice.dataset.view = view;
    choice.addEventListener("click", () => {
      if (state.balanceView === view) return;
      state.balanceView = view;
      update();
    });
    toggle.append(choice);
  }
  card.append(heading, toggle, content);

  const update = () => {
    for (const item of toggle.children) item.setAttribute("aria-pressed", String(item.dataset.view === state.balanceView));
    year.wrapper.hidden = range.input.value !== "year";
    const selectedPeriod = year.wrapper.hidden ? range.input.value : year.input.value;
    let period;
    try {
      period = calculateMonthlyBalancePeriod(history, selectedPeriod, currentMonth);
    } catch (error) {
      if (!(error instanceof TypeError)) throw error;
      content.replaceChildren(element("p", "empty-copy", "Gli importi del periodo superano l’intervallo rappresentabile."));
      return;
    }
    const summary = element("div", "balance-summary");
    for (const [label, cents] of [["Bilancio del periodo", period.totalCents], ["Media mensile", period.averageCents],
      ["Entrate del periodo", period.incomeCents], ["Uscite del periodo", -period.expenseCents]]) {
      const metric = element("div", "investment-metric");
      const tone = state.amountsHidden ? "" : cents > 0 ? "positive" : cents < 0 ? "negative" : "";
      const amount = balanceAmount(state, cents);
      if (amount.length > 13) summary.classList.add("balance-summary-wide");
      metric.append(element("span", "metric-detail", label), element("strong", tone, amount));
      summary.append(metric);
    }
    content.replaceChildren(summary);
    if (!period.months.some(({ balanceCents }) => balanceCents !== null)) {
      content.append(element("p", "empty-copy", "Nessun movimento registrato nel periodo."));
    }
    if (!period.months.length) return;
    if (state.amountsHidden) content.append(element("p", "metric-detail", "Importi nascosti"));
    else if (state.balanceView === "table") content.append(balanceTable(period));
    else content.append(monthlyBalancePlot(period.months));
  };
  range.input.addEventListener("change", () => { state.balancePeriod = range.input.value; update(); });
  year.input.addEventListener("change", () => { state.balanceYear = year.input.value; update(); });
  update();
  return card;
}

function balanceAmount(state, cents) {
  return hidden(state, formatEuro(cents, { signDisplay: "exceptZero" }));
}

function balanceTable({ months, totalCents }) {
  const annual = months.length > 12;
  const start = months[0].month;
  const end = months.at(-1).month;
  const sameYear = start.slice(0, 4) === end.slice(0, 4);
  const shortMonth = (month) => BALANCE_MONTHS[Number(month.slice(5)) - 1];
  const shortDate = (month) => `${shortMonth(month)} ${month.slice(0, 4)}`;
  const table = element("table", "balance-table");
  table.setAttribute("aria-label", annual ? "Bilancio per anno" : "Bilancio per mese");
  const addRow = (section, label, cents, detail = "") => {
    const row = section.insertRow();
    const heading = element("th", "", label);
    heading.scope = "row";
    if (detail) heading.append(element("small", "", detail));
    const cell = element("td", cents > 0 ? "positive" : cents < 0 ? "negative" : "",
      cents === null ? "—" : formatEuro(cents, { signDisplay: "exceptZero" }));
    if (cell.textContent.length > 14) table.classList.add("balance-table-wide");
    if (cents === null) cell.setAttribute("aria-label", "Nessun movimento registrato");
    row.append(heading, cell);
  };
  const total = sameYear ? `Totale ${start.slice(0, 4)}` : "Totale periodo";
  const extent = sameYear && months.length === 12 ? "" : start === end ? shortDate(start) : `${shortDate(start)} – ${shortDate(end)}`;
  addRow(table.createTHead(), total, totalCents, extent);
  const body = table.createTBody();
  if (annual) {
    for (const row of annualBalances(months)) {
      const first = shortMonth(row.start);
      const last = shortMonth(row.end);
      const detail = first === last ? first : first === "Gen" && last === "Dic" ? "" : `${first} – ${last}`;
      addRow(body, row.year, row.balanceCents, detail);
    }
  } else {
    for (const { month, balanceCents } of months) {
      const name = formatMonth(month);
      const label = name[0].toUpperCase() + name.slice(1);
      addRow(body, sameYear ? label.split(" ")[0] : label, balanceCents);
    }
  }
  if (body.querySelector("td[aria-label]")) {
    table.createCaption().textContent = "—  Nessun movimento registrato";
  }
  return table;
}

function balanceScale(months) {
  let min = 0;
  let max = 0;
  for (const { balanceCents } of months) {
    if (balanceCents < min) min = balanceCents;
    if (balanceCents > max) max = balanceCents;
  }
  if (min === max) { min = -100; max = 100; }
  const rawStep = Math.max(1, (max - min) / 4);
  const magnitude = 10 ** Math.floor(Math.log10(rawStep));
  const step = [1, 2, 5, 10].find((factor) => factor * magnitude >= rawStep) * magnitude;
  const low = Math.max(Number.MIN_SAFE_INTEGER, Math.floor(min / step) * step);
  const high = Math.min(Number.MAX_SAFE_INTEGER, Math.ceil(max / step) * step);
  const ticks = [];
  for (let tick = Math.ceil(low / step) * step; tick <= high; tick += step) ticks.push(tick || 0);
  return { ticks, y: (value) => 16 + (high - value) / (high - low) * (BALANCE_PLOT_HEIGHT - 32) };
}

function monthlyBalancePlot(months) {
  const figure = element("div", "monthly-balance-figure");
  const tooltip = element("p", "balance-tooltip");
  tooltip.setAttribute("role", "status");
  const layout = element("div", "balance-plot-layout");
  const axis = element("div", "balance-axis");
  axis.setAttribute("aria-hidden", "true");
  const viewport = element("div", "balance-scroll");
  viewport.setAttribute("role", "group");
  viewport.setAttribute("aria-label", "Bilanci mensili registrati");
  const plot = element("div", "balance-plot");
  plot.style.setProperty("--month-count", months.length);
  viewport.append(plot);
  layout.append(axis, viewport);
  figure.append(tooltip, layout);

  const { ticks, y } = balanceScale(months);
  const zero = y(0);
  const grid = svgNode("svg", { class: "balance-grid", height: BALANCE_PLOT_HEIGHT, "aria-hidden": "true" });
  const compact = new Intl.NumberFormat("it-IT", { notation: "compact", maximumFractionDigits: 2 });
  for (const tick of ticks) {
    const text = Math.abs(tick) >= 100_000_000 ? `${compact.format(tick / 100)} €` : formatEuro(tick);
    const label = element("span", tick === 0 ? "balance-axis-zero" : "", text);
    label.style.top = `${y(tick)}px`;
    axis.append(label);
    grid.append(svgNode("line", { x1: 0, x2: "100%", y1: y(tick), y2: y(tick), class: tick === 0 ? "balance-zero-line" : "chart-grid" }));
  }
  plot.append(grid);

  let selected;
  let latestRecorded;
  let group;
  let columns;
  let year;
  let yearMonths;
  const clear = () => {
    selected?.setAttribute("aria-pressed", "false");
    tooltip.replaceChildren();
    selected = null;
  };
  viewport.addEventListener("keydown", (event) => {
    if (event.key === "Escape") clear();
  });
  for (const { month, balanceCents } of months) {
    const monthYear = month.slice(0, 4);
    if (year !== monthYear) {
      year = monthYear;
      group = element("div", "balance-year");
      yearMonths = 0;
      columns = element("div", "balance-columns");
      const footer = element("div", "balance-year-footer");
      footer.append(element("span", "", year));
      group.append(columns, footer);
      plot.append(group);
    }
    group.style.setProperty("--year-months", ++yearMonths);

    const abbreviation = BALANCE_MONTHS[Number(month.slice(5)) - 1];
    const value = balanceCents === null ? "Nessun movimento registrato" : formatEuro(balanceCents, { signDisplay: "exceptZero" });
    const dateLabel = `${abbreviation} ${year}`;
    const column = button("", `${dateLabel}, ${value}`, "balance-month");
    column.setAttribute("aria-pressed", "false");
    column.addEventListener("click", () => {
      const wasSelected = selected === column;
      clear();
      if (wasSelected) return;
      selected = column;
      column.setAttribute("aria-pressed", "true");
      tooltip.append(element("span", "", dateLabel), element("strong", "", value));
    });

    const mark = svgNode("svg", { height: BALANCE_PLOT_HEIGHT, "aria-hidden": "true" });
    if (balanceCents === null || balanceCents === 0) {
      mark.append(svgNode("circle", { cx: "50%", cy: zero, r: 3.5, class: balanceCents === null ? "balance-missing" : "balance-neutral" }));
    } else {
      const end = y(balanceCents);
      mark.append(svgNode("rect", { x: "50%", y: Math.min(zero, end), width: 24, height: Math.abs(zero - end), rx: 3, transform: "translate(-12 0)", class: balanceCents > 0 ? "balance-gain" : "balance-loss" }));
    }
    if (balanceCents !== null) latestRecorded = column;
    const label = element("span", "balance-month-label", abbreviation);
    label.setAttribute("aria-hidden", "true");
    const amount = element("span", "balance-inline", balanceCents === null ? "—" : value);
    if (balanceCents) amount.classList.add(balanceCents > 0 ? "positive" : "negative");
    amount.setAttribute("aria-hidden", "true");
    column.append(mark, label, amount);
    columns.append(column);
  }

  const legend = element("p", "balance-legend chart-legend");
  for (const [className, label] of [["balance-neutral", "Bilancio zero"], ["balance-missing", "Nessun movimento"]]) {
    const symbol = svgNode("svg", { width: 9, height: 9, viewBox: "0 0 9 9", "aria-hidden": "true" });
    symbol.append(svgNode("circle", { cx: 4.5, cy: 4.5, r: 3.5, class: className }));
    const item = element("span");
    item.append(symbol, document.createTextNode(label));
    legend.append(item);
  }
  figure.append(legend);
  // Distribuisce lo spazio residuo tra colonne intere, anche ruotando il telefono.
  let visible;
  const alignMonths = () => {
    if (!viewport.isConnected || !viewport.clientWidth) return;
    const first = visible ? Math.round(viewport.scrollLeft / (plot.offsetWidth / months.length)) : null;
    plot.style.removeProperty("width");
    const available = viewport.clientWidth;
    const minimum = plot.getBoundingClientRect().width / months.length;
    visible = Math.max(1, Math.min(months.length, Math.floor(available / minimum)));
    const width = available / visible;
    plot.style.width = `${width * months.length}px`;
    const index = latestRecorded && first === null
      ? Math.round(latestRecorded.offsetLeft / width) + (visible >= 3 ? 2 : 1) - visible
      : first ?? 0;
    viewport.scrollLeft = Math.max(0, index) * width;
  };
  if (window.ResizeObserver) new window.ResizeObserver(alignMonths).observe(viewport);
  else window.requestAnimationFrame(alignMonths);
  return figure;
}

function expenseBreakdownAnalysisCard(state) {
  const card = element("section", "chart-card"); card.append(element("h2", "setting-title", "Suddivisione delle spese"));
  if (!canEditMonth(state, state.analysisMonth)) {
    card.append(element("p", "empty-copy", "La ripartizione delle spese è disponibile solo per i mesi attivi."));
    return card;
  }
  const summary = calculateMonthlySummary(state.movements, state.analysisMonth);
  if (summary.expenseCents === 0) { card.append(element("p", "empty-copy", "Nessuna uscita registrata nel mese selezionato.")); return card; }
  const types = [["fixed", "Fisse", "#7299EA"], ["variable", "Variabili", "#E3B66F"], ["extraordinary", "Straordinarie", "#A78BDF"]];
  for (const [type, label, color] of types) {
    const value = summary.byExpenseType[type];
    const share = value / summary.expenseCents;
    const row = element("div", "expense-share");
    const amount = hidden(state, `${formatEuro(value)} · ${share.toLocaleString("it-IT", { style: "percent", maximumFractionDigits: 1 })}`);
    row.append(element("span", "", label), element("strong", "", amount));
    const bar = svgNode("svg", { viewBox: "0 0 100 5", preserveAspectRatio: "none", "aria-hidden": true });
    bar.append(svgNode("rect", { width: 100, height: 5, fill: "var(--line)" }), svgNode("rect", { width: share * 100, height: 5, fill: color }));
    row.append(bar);
    card.append(row);
  }
  return card;
}

function shortChartDate(civilDate) { return `${civilDate.slice(8, 10)}/${civilDate.slice(5, 7)}/${civilDate.slice(2, 4)}`; }

function compareSnapshotsDescending(left, right) {
  return compareSnapshots(right, left);
}

function pendingView(title, copy, note) {
  const state = element("section", "empty-state");
  const mark = element("div", "app-mark"); mark.setAttribute("aria-hidden", "true");
  for (let index = 0; index < 3; index += 1) mark.append(element("i"));
  state.append(mark, element("h1", "page-title", title), element("p", "empty-copy", copy), element("p", "feature-note", note));
  return state;
}

function settingsView(state, render) {
  const section = element("section", "preferences");
  section.append(element("h1", "page-title", "Impostazioni"));
  const backupDate = state.settings.find((item) => item.key === "backup.lastExportPreparedAt")?.value;
  const backupStatus = state.maintenance.pending ? "Copia di sicurezza richiesta per il consolidamento" :
    backupDate ? `Ultimo file preparato il ${new Date(backupDate).toLocaleDateString("it-IT")}` : "Nessun backup esportato";
  const groups = [
    ["Movimenti", [
      ["Categorie", "Personalizza le categorie di entrate e uscite", "tag", "Gestisci categorie", "categoriesPanel"],
      ["Ricorrenze previste", "Gestisci i modelli dei movimenti previsti", "repeat", "Gestisci movimenti previsti ricorrenti", "recurringPlannedPanel"]
    ]],
    ["Dati e privacy", [
      ["Backup e ripristino", backupStatus, "archive", "Apri backup e ripristino", "backupPanel"],
      ["Privacy e PIN", state.pinRecord ? "Blocco con PIN attivo" : "Blocco con PIN disattivato", "safe", state.pinRecord ? "Gestisci PIN" : "Attiva PIN", "pinPanel"]
    ]]
  ];
  for (const [title, options] of groups) {
    const group = element("section", "preference-group");
    group.append(element("h2", "dashboard-title", title));
    for (const [name, description, glyph, action, field] of options) {
      const row = button("", action, "preference-link");
      const badge = element("span", `row-glyph pref-${glyph}`);
      badge.append(icon(glyph));
      const copy = element("span", "row-copy");
      copy.append(element("strong", "", name), element("small", "", description));
      row.setAttribute("aria-description", description);
      row.append(badge, copy, icon("forward"));
      row.addEventListener("click", () => { state[field] = true; render(); });
      group.append(row);
    }
    if (title === "Movimenti") group.append(assistantPreference(state));
    section.append(group);
  }
  section.append(storageProtectionRow(state, render));
  const erase = button("Cancella tutti i dati", "Cancella tutti i dati", "delete-button erase-entry");
  erase.addEventListener("click", () => { state.erasePanel = true; state.eraseConfirmed = false; render(); });
  section.append(erase, element("p", "settings-version", `Versione ${APP_VERSION}`));
  if (state.categoriesPanel) section.append(modal("Categorie", categoriesPanel(state, render), () => { state.categoriesPanel = false; render(); }));
  if (state.recurringPlannedPanel) section.append(modal("Movimenti previsti ricorrenti", recurringPlannedPanel(state, render), () => { state.recurringPlannedPanel = false; state.editingRecurringTemplateId = null; render(); }));
  if (state.backupPanel) section.append(modal("Backup e ripristino", backupPanel(state, render), () => { state.backupPanel = false; state.pendingRestore = null; render(); }));
  if (state.erasePanel) section.append(modal("Cancella tutti i dati", erasePanel(state, render), () => { state.erasePanel = false; state.eraseConfirmed = false; render(); }));
  if (state.pinPanel) section.append(modal("Privacy e PIN", pinPanel(state, render), () => { state.pinPanel = false; render(); }));
  return section;
}

function storageProtectionRow(state, render) {
  const protection = state.storageProtection ?? { status: STORAGE_PROTECTION_STATUS.unavailable, reason: "check-failed" };
  const details = {
    [STORAGE_PROTECTION_STATUS.protected]: ["Protetta", "Il browser ha confermato la persistenza. Riduce il rischio di rimozione automatica, ma non sostituisce il backup."],
    [STORAGE_PROTECTION_STATUS.unprotected]: ["Non protetta", "Il browser non ha confermato la persistenza. Puoi richiederla di nuovo, ma la decisione resta del browser."],
    [STORAGE_PROTECTION_STATUS.unavailable]: ["Funzionalità non disponibile", protection.reason === "non-secure-context" ? "Disponibile solo in un contesto sicuro HTTPS (o equivalente locale). I dati restano locali; crea backup regolari." : "Questo browser non consente di verificare o richiedere la persistenza. I dati restano locali; crea backup regolari."]
  }[protection.status];
  const row = element("article", "setting-row storage-protection-row"); const copy = element("div");
  copy.append(element("h2", "setting-title", "Archiviazione dati"), element("p", "setting-description", details[1]));
  const status = element("span", `availability storage-${protection.status}`, details[0]); status.setAttribute("role", "status");
  row.append(copy, status);
  if (protection.status === STORAGE_PROTECTION_STATUS.unprotected) {
    const request = button("Richiedi protezione", "Richiedi la persistenza dei dati al browser", "secondary-button");
    request.addEventListener("click", async () => {
      request.disabled = true;
      state.storageProtection = await requestStorageProtection();
      render();
    });
    row.append(request);
  }
  return row;
}

function recurringPlannedPanel(state, render) {
  const panel = element("section", "backup-panel");
  const editing = state.recurringPlannedMovements.find((item) => item.id === state.editingRecurringTemplateId) ?? null;
  panel.append(element("p", "empty-copy", "Quando Capitale è aperta, ogni ricorrenza attiva genera un previsto per il mese corrente. Le istanze scadute vengono eliminate e il modello resta disponibile."), recurringTemplateForm(state, render, editing));
  const list = element("section", "position-list");
  for (const template of [...state.recurringPlannedMovements].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const category = state.categories.find((item) => item.id === template.categoryId);
    const row = element("article", "position-row"); const copy = element("div"); const actions = element("div", "position-actions");
    copy.append(element("strong", "position-name", category?.name ?? "Categoria archiviata"), element("p", "metric-detail", `${template.kind === "income" ? "Entrata" : "Uscita"} · giorno ${template.dayOfMonth} · ${template.active ? "Attiva" : "Disattivata"}`));
    const edit = button("✎", "Modifica ricorrenza", "action-button"); edit.addEventListener("click", () => { state.editingRecurringTemplateId = template.id; render(); });
    const toggle = button(template.active ? "Ⅱ" : "▶", template.active ? "Disattiva ricorrenza" : "Attiva ricorrenza", "action-button"); toggle.addEventListener("click", async () => { await state.database.put(STORE.recurringPlannedMovements, { ...template, active: !template.active, updatedAt: new Date().toISOString() }); await state.refreshPositions(); });
    const remove = button("⌫", "Elimina ricorrenza", "action-button danger-button"); remove.addEventListener("click", async () => { if (!window.confirm("Eliminare questa ricorrenza? I previsti già creati resteranno disponibili.")) return; await state.database.delete(STORE.recurringPlannedMovements, template.id); if (state.editingRecurringTemplateId === template.id) state.editingRecurringTemplateId = null; await state.refreshPositions(); });
    actions.append(edit, toggle, remove); row.append(copy, actions); list.append(row);
  }
  if (!state.recurringPlannedMovements.length) list.append(element("p", "empty-copy", "Nessuna ricorrenza prevista."));
  panel.append(list); return panel;
}

function recurringTemplateForm(state, render, editing = null) {
  const form = element("form", "position-form"); form.append(element("h2", "setting-title", editing ? "Modifica ricorrenza" : "Nuova ricorrenza"));
  const kind = selectField("Tipo", "recurring-kind", [["expense", "Uscita"], ["income", "Entrata"]]); const expenseType = selectField("Tipologia di spesa", "recurring-expense-type", [["fixed", "Fissa"], ["variable", "Variabile"], ["extraordinary", "Straordinaria"]]); const category = selectField("Categoria", "recurring-category", []); const amount = inputField("Importo (€)", "recurring-amount", "text", "0,00"); amount.input.inputMode = "decimal"; const day = inputField("Giorno del mese", "recurring-day", "number", "1"); day.input.min = "1"; day.input.max = "31"; day.input.inputMode = "numeric"; const description = inputField("Descrizione (facoltativa)", "recurring-description", "text", ""); description.input.required = false; const active = document.createElement("input"); active.type = "checkbox"; active.checked = editing?.active ?? true; const activeLabel = element("label", "field-label", "Ricorrenza attiva"); activeLabel.htmlFor = "recurring-active"; active.id = "recurring-active"; const error = element("p", "form-error"); const save = button(editing ? "Salva ricorrenza" : "Crea ricorrenza", "Salva ricorrenza", "primary-button"); save.type = "submit";
  const updateCategories = () => { const isExpense = kind.input.value === "expense"; expenseType.wrapper.hidden = !isExpense; category.input.replaceChildren(); for (const item of state.categories.filter((item) => !item.archived && item.kind === kind.input.value && (!isExpense || item.expenseType === expenseType.input.value))) { const option = document.createElement("option"); option.value = item.id; option.textContent = item.name; category.input.append(option); } };
  kind.input.addEventListener("change", updateCategories); expenseType.input.addEventListener("change", updateCategories);
  if (editing) { kind.input.value = editing.kind; expenseType.input.value = editing.expenseType ?? "fixed"; amount.input.value = String(editing.amountCents / 100).replace(".", ","); day.input.value = String(editing.dayOfMonth); description.input.value = editing.description ?? ""; }
  updateCategories(); if (editing) category.input.value = editing.categoryId;
  form.append(kind.wrapper, expenseType.wrapper, category.wrapper, amount.wrapper, day.wrapper, description.wrapper, activeLabel, active, error, save);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.textContent = "";
    save.disabled = true;
    try {
      const now = new Date();
      const today = todayCivilDate(now);
      const timestamp = now.toISOString();
      const template = {
        id: editing?.id ?? createId(),
        kind: kind.input.value,
        amountCents: parseEuroToCents(amount.input.value),
        categoryId: category.input.value,
        dayOfMonth: Number(day.input.value),
        startsOn: editing?.startsOn ?? today,
        active: active.checked,
        description: description.input.value.trim() || undefined,
        createdAt: editing?.createdAt ?? timestamp,
        updatedAt: timestamp
      };
      if (template.kind === "expense") template.expenseType = expenseType.input.value;
      assertRecurringPlannedMovement(template);
      if (editing) {
        await state.database.put(STORE.recurringPlannedMovements, template);
      } else {
        await state.database.saveRecurringPlannedMovement(template, { month: today.slice(0, 7), createId, now: timestamp });
      }
      state.editingRecurringTemplateId = null;
      await state.refreshPositions();
    } catch (exception) {
      error.textContent = exception.message || "Non è stato possibile salvare la ricorrenza.";
      save.disabled = false;
    }
  });
  return form;
}

function erasePanel(state, render) {
  const panel = element("section", "backup-panel"); const status = element("p", "form-error");
  panel.append(element("p", "empty-copy", "Questa azione cancella posizioni, fotografie, movimenti, categorie personalizzate, impostazioni e PIN locali. Non può essere annullata."), element("p", "feature-note", "Prima di procedere puoi salvare un backup JSON completo."));
  const backup = button("Crea backup prima di cancellare", "Crea backup JSON prima della cancellazione", "secondary-button");
  backup.addEventListener("click", async () => { try { downloadJson(await createBackup(state.database), backupFilename()); await markBackupPrepared(state); status.textContent = "Backup preparato: verifica il salvataggio nel browser prima di continuare."; } catch (error) { status.textContent = error.message || "Non è stato possibile preparare il backup."; } });
  panel.append(backup);
  if (!state.eraseConfirmed) { const acknowledge = button("Ho compreso: continua", "Prima conferma per cancellare tutti i dati", "delete-button"); acknowledge.addEventListener("click", () => { state.eraseConfirmed = true; render(); }); panel.append(acknowledge, status); return panel; }
  const erase = button("Cancella definitivamente tutti i dati", "Seconda conferma: cancella definitivamente tutti i dati", "delete-button");
  erase.addEventListener("click", async () => { try { erase.disabled = true; await state.database.clearAllData(); state.pinRecord = null; state.locked = false; state.erasePanel = false; state.eraseConfirmed = false; await state.maintainMonths({ reload: true }); } catch (error) { status.textContent = error.message || "Cancellazione locale non riuscita."; erase.disabled = false; } });
  panel.append(element("p", "feature-note", "Seconda conferma richiesta: i dati verranno rimossi solo premendo il pulsante seguente."), erase, status); return panel;
}

function categoriesPanel(state, render) {
  const panel = element("section", "backup-panel");
  const form = element("form", "position-form");
  const kind = selectField("Tipo", "category-kind", [["expense", "Uscita"], ["income", "Entrata"]]);
  const expenseType = selectField("Tipologia di uscita", "category-expense-type", [["fixed", "Fissa"], ["variable", "Variabile"], ["extraordinary", "Straordinaria"]]);
  const name = inputField("Nome categoria", "category-name", "text", "es. Farmacia");
  const error = element("p", "form-error"); const add = button("Aggiungi categoria", "Aggiungi categoria", "primary-button"); add.type = "submit";
  const updateType = () => { expenseType.wrapper.hidden = kind.input.value !== "expense"; expenseType.input.required = kind.input.value === "expense"; };
  kind.input.addEventListener("change", updateType); updateType(); form.append(kind.wrapper, expenseType.wrapper, name.wrapper, error, add);
  form.addEventListener("submit", async (event) => { event.preventDefault(); error.textContent = ""; try { const categoryName = name.input.value.trim(); if (!categoryName) throw new Error("Inserisci un nome per la categoria."); const duplicate = state.categories.some((category) => !category.archived && category.kind === kind.input.value && category.expenseType === (kind.input.value === "expense" ? expenseType.input.value : null) && category.name.toLocaleLowerCase("it-IT") === categoryName.toLocaleLowerCase("it-IT")); if (duplicate) throw new Error("Esiste già una categoria con questo nome."); await state.database.put(STORE.categories, { id: createId(), kind: kind.input.value, expenseType: kind.input.value === "expense" ? expenseType.input.value : null, name: categoryName, archived: false, builtIn: false }); name.input.value = ""; await state.refreshPositions(); } catch (exception) { error.textContent = exception.message || "Non è stato possibile aggiungere la categoria."; } });
  panel.append(form);
  const list = element("section", "position-list");
  for (const category of [...state.categories].sort((left, right) => `${left.kind}${left.expenseType ?? ""}${left.name}`.localeCompare(`${right.kind}${right.expenseType ?? ""}${right.name}`, "it"))) {
    const row = element("article", "position-row"); const copy = element("div"); const label = category.kind === "income" ? "Entrata" : ({ fixed: "Fissa", variable: "Variabile", extraordinary: "Straordinaria" }[category.expenseType] ?? "Uscita"); copy.append(element("strong", "position-name", category.name), element("p", "metric-detail", category.archived ? `Archiviata · ${label}` : label)); const archive = button(category.archived ? "Ripristina" : "Archivia", category.archived ? `Ripristina ${category.name}` : `Archivia ${category.name}`, "text-button"); archive.addEventListener("click", async () => { if (!category.archived && !window.confirm(`Archiviare “${category.name}”? I movimenti esistenti resteranno invariati.`)) return; await state.database.put(STORE.categories, { ...category, archived: !category.archived }); await state.refreshPositions(); }); row.append(copy, archive); list.append(row);
  }
  panel.append(list); return panel;
}

function pinPanel(state, render) { const panel = element("section", "backup-panel"); panel.append(element("p", "empty-copy", "Il PIN blocca l’interfaccia, ma non cifra il database locale né i backup.")); if (state.pinRecord) { const disable = button("Disattiva PIN", "Disattiva PIN", "delete-button"); disable.addEventListener("click", async () => { if (!window.confirm("Disattivare il PIN?")) return; await state.database.delete(STORE.security, "pin"); state.pinRecord = null; state.pinPanel = false; render(); }); panel.append(disable); return panel; } const pin = inputField("Nuovo PIN", "new-pin", "password", "4–8 cifre"); pin.input.inputMode = "numeric"; const confirm = inputField("Conferma PIN", "confirm-pin", "password", "Ripeti il PIN"); confirm.input.inputMode = "numeric"; const error = element("p", "form-error"); const save = button("Attiva PIN", "Attiva PIN", "primary-button"); save.addEventListener("click", async () => { try { if (pin.input.value !== confirm.input.value) throw new Error("I PIN non coincidono."); state.pinRecord = await createPinRecord(pin.input.value); await state.database.put(STORE.security, state.pinRecord); state.pinPanel = false; render(); } catch (exception) { error.textContent = exception.message; } }); panel.append(pin.wrapper, confirm.wrapper, error, save); return panel; }

function backupPanel(state, render) {
  const panel = element("section", "backup-panel"); const standard = button("Scarica backup JSON", "Scarica backup JSON", "primary-button"); const password = inputField("Password per backup cifrato o ripristino", "backup-password", "password", "Almeno 8 caratteri se cifrato"); password.input.required = false; const encrypted = button("Scarica backup cifrato", "Scarica backup cifrato", "secondary-button"); const csvMovements = button("Esporta movimenti CSV", "Esporta movimenti CSV", "secondary-button"); const csvPlannedMovements = button("Esporta previsti CSV", "Esporta movimenti previsti CSV", "secondary-button"); const csvPositions = button("Esporta patrimonio CSV", "Esporta patrimonio CSV", "secondary-button"); const file = inputField("File di backup", "backup-file", "file", ""); file.input.accept = ".json,application/json"; const load = button("Verifica file per ripristino", "Verifica file per ripristino", "secondary-button"); const status = element("p", "form-error");
  if (state.maintenance.pending) panel.append(consolidationPanel(state, password));
  standard.addEventListener("click", async () => { try { downloadJson(await createBackup(state.database), backupFilename()); await markBackupPrepared(state); status.textContent = "Backup JSON preparato per il download."; } catch (error) { status.textContent = error.message; } });
  encrypted.addEventListener("click", async () => { try { encrypted.disabled = true; downloadJson(await encryptBackup(await createBackup(state.database), password.input.value), backupFilename(true)); await markBackupPrepared(state); status.textContent = "Backup cifrato preparato per il download."; } catch (error) { status.textContent = error.message; } finally { encrypted.disabled = false; } });
  csvMovements.addEventListener("click", () => downloadText(movementsCsv(state.movements, state.categories), "Capitale_movimenti.csv", "text/csv;charset=utf-8")); csvPlannedMovements.addEventListener("click", () => downloadText(plannedMovementsCsv(state.plannedMovements, state.categories), "Capitale_previsti.csv", "text/csv;charset=utf-8")); csvPositions.addEventListener("click", () => downloadText(positionsCsv(state.positions), "Capitale_patrimonio.csv", "text/csv;charset=utf-8"));
  load.addEventListener("click", async () => { try { const selected = file.input.files?.[0]; if (!selected) throw new Error("Seleziona prima un file di backup."); const parsed = JSON.parse(await selected.text()); state.pendingRestore = parsed.format === "capitale-encrypted-backup" ? await decryptBackup(parsed, password.input.value) : validateBackup(parsed); render(); } catch (error) { status.textContent = error.message || "File di backup non valido."; } });
  if (!state.maintenance.pending) {
    panel.append(element("p", "empty-copy", "Il backup standard contiene dati finanziari leggibili. Quello cifrato richiede la password per il ripristino."), standard, password.wrapper, encrypted);
  }
  panel.append(csvMovements, csvPlannedMovements, csvPositions, file.wrapper, load);
  if (state.pendingRestore) {
    const counts = Object.entries(state.pendingRestore.data).map(([store, records]) => `${store}: ${records.length}`).join(" · ");
    const restore = button("Conferma ripristino completo", "Conferma ripristino completo", "delete-button");
    const original = confirmationField("Conserverò questo file originale come copia di sicurezza.");
    panel.append(element("p", "feature-note", `Backup verificato — ${counts}`));
    if (restoreNeedsSafetyCopy(state.pendingRestore, state.now())) {
      panel.append(element("p", "empty-copy", RETENTION_NOTICE), original.wrapper);
    }
    restore.addEventListener("click", async () => {
      if (!window.confirm("Sicuro di voler sostituire tutti i dati locali con questo backup?")) return;
      restore.disabled = true;
      status.textContent = "";
      try {
        await restoreBackup(state.database, state.pendingRestore, { originalFileKept: original.input.checked });
        state.pendingRestore = null;
        state.backupPanel = false;
        await state.maintainMonths({ reload: true });
      } catch (error) {
        status.textContent = error.message || "Ripristino locale non riuscito.";
        restore.disabled = false;
      }
    });
    panel.append(restore);
  }
  const automatic = webhookPanel(state.webhookBackup, { element, button, inputField });
  panel.append(status, automatic.panel);
  state.unsubscribeWebhookPanel = automatic.subscribe?.();
  return panel;
}

function consolidationPanel(state, password) {
  const section = element("section", "backup-panel");
  const standard = button("Scarica copia preliminare JSON", "Scarica copia preliminare JSON", "secondary-button");
  const encrypted = button("Scarica copia preliminare cifrata", "Scarica copia preliminare cifrata", "secondary-button");
  const saved = confirmationField("Ho verificato che il file sia salvato e lo conserverò.");
  const confirm = button("Conferma consolidamento", "Conferma consolidamento", "primary-button");
  const status = element("p", "form-error");
  status.setAttribute("role", "status");
  const confirmation = element("div", "backup-panel");
  confirmation.hidden = true;
  confirm.disabled = true;
  let safetyCopy;
  const prepare = async (withPassword) => {
    standard.disabled = encrypted.disabled = true;
    confirmation.hidden = true;
    saved.input.checked = false;
    confirm.disabled = true;
    try {
      const { backup, safetyCopy: proof } = await createConsolidationBackup(state.database, state.now());
      const file = withPassword ? await encryptBackup(backup, password.input.value) : backup;
      downloadJson(file, backupFilename(withPassword, state.now()));
      await markBackupPrepared(state);
      safetyCopy = proof;
      confirmation.hidden = false;
      status.textContent = "File preparato. Apri File o la cartella dei download e verifica che sia disponibile.";
    } catch (error) {
      status.textContent = error.message || "Non è stato possibile preparare la copia.";
    } finally {
      standard.disabled = encrypted.disabled = false;
    }
  };
  standard.addEventListener("click", () => void prepare(false));
  encrypted.addEventListener("click", () => void prepare(true));
  saved.input.addEventListener("change", () => { confirm.disabled = !saved.input.checked; });
  confirm.addEventListener("click", async () => {
    if (!saved.input.checked || !safetyCopy) return;
    standard.disabled = encrypted.disabled = saved.input.disabled = confirm.disabled = true;
    try {
      await state.maintainMonths({ safetyCopy, reload: true });
    } catch (error) {
      status.textContent = error.message || "Il consolidamento non è riuscito.";
      standard.disabled = encrypted.disabled = saved.input.disabled = false;
      confirm.disabled = !saved.input.checked;
    }
  });
  confirmation.append(saved.wrapper, confirm);
  section.append(element("h3", "setting-title", "Copia di sicurezza prima del consolidamento"),
    element("p", "empty-copy", RETENTION_NOTICE),
    element("p", "empty-copy", "Salva una copia completa e conferma di averla conservata. Il file JSON standard contiene dati finanziari leggibili."),
    standard, password.wrapper, encrypted, confirmation, status);
  return section;
}

function confirmationField(text) {
  const wrapper = element("label", "field-label backup-confirmation");
  const input = document.createElement("input");
  input.type = "checkbox";
  wrapper.append(input, document.createTextNode(` ${text}`));
  return { wrapper, input };
}

function createNavigation(state, render) {
  const nav = element("nav", "bottom-nav"); nav.setAttribute("aria-label", "Navigazione principale");
  for (const [id, label] of NAV_ITEMS) {
    const item = button("", label, `nav-item${state.current === id ? " is-active" : ""}`);
    item.setAttribute("aria-current", state.current === id ? "page" : "false"); item.append(icon(id), element("span", "nav-label", label));
    item.addEventListener("click", () => { state.current = id; render(); window.scrollTo(0, 0); }); nav.append(item);
  }
  return nav;
}

function metricCard(label, value, detail) { const card = element("article", "metric-card"); card.append(element("p", "card-label", label), element("strong", "metric-value", value)); if (detail) card.append(element("p", "metric-detail", detail)); return card; }
function colorSwatch(color) { const swatch = element("i", "chart-swatch"); swatch.style.backgroundColor = color; swatch.setAttribute("aria-hidden", "true"); return swatch; }
function investmentMetric(label, state, cents, percent = null) { const item = element("div", "investment-metric"); const value = cents == null ? "—" : `${cents >= 0 && label === "Plus/minus non realizzata" ? "+" : cents < 0 ? "−" : ""}${hidden(state, formatEuro(Math.abs(cents)))}`; item.append(element("span", "metric-detail", label), element("strong", cents != null && cents < 0 ? "negative" : "", state.amountsHidden ? "••••••" : value)); if (percent != null) item.append(element("span", "metric-detail", hidden(state, `${percent >= 0 ? "+" : ""}${percent.toLocaleString("it-IT", { maximumFractionDigits: 2 })}%`))); return item; }
function inputField(label, name, type, placeholder) { const wrapper = element("label", "form-field"); wrapper.append(element("span", "field-label", label)); const input = element("input", "field-input"); input.name = name; input.type = type; input.placeholder = placeholder; input.required = true; wrapper.append(input); return { wrapper, input }; }
function selectField(label, name, options) { const wrapper = element("label", "form-field"); wrapper.append(element("span", "field-label", label)); const input = element("select", "field-input"); input.name = name; for (const [value, text] of options) { const option = document.createElement("option"); option.value = value; option.textContent = text; input.append(option); } wrapper.append(input); return { wrapper, input }; }
function positionTypeLabel(type) { return { checking: "Conto corrente", deposit: "Conto deposito", etf: "ETF", bond: "Obbligazione", cash: "Contanti" }[type] ?? type; }
function formatMonth(month) { const [year, monthNumber] = month.split("-").map(Number); return new Intl.DateTimeFormat("it-IT", { month: "long", year: "numeric" }).format(new Date(year, monthNumber - 1, 1)); }
function downloadJson(data, filename) { const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })); const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 0); }
function downloadText(data, filename, type) { const url = URL.createObjectURL(new Blob([data], { type })); const link = document.createElement("a"); link.href = url; link.download = filename; link.click(); setTimeout(() => URL.revokeObjectURL(url), 0); }
function backupFilename(encrypted = false, now = new Date()) { const pad = (value) => String(value).padStart(2, "0"); const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}`; return `Capitale_backup_${stamp}${encrypted ? ".encrypted" : ""}.json`; }
async function markBackupPrepared(state) { const value = new Date().toISOString(); await state.database.put(STORE.settings, { key: "backup.lastExportPreparedAt", value }); state.settings = [...state.settings.filter((item) => item.key !== "backup.lastExportPreparedAt"), { key: "backup.lastExportPreparedAt", value }]; }
function createId() { return globalThis.crypto?.randomUUID?.() ?? `id-${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function hidden(state, value) { return state.amountsHidden && /[€—\d]/.test(value) ? "••••••" : value; }

export function renderFatalError(root, error) { root.replaceChildren(); const panel = element("section", "error-panel"); panel.append(element("h1", "page-title", "Archivio locale non disponibile"), element("p", "", error.message || "Riprova dopo aver verificato le impostazioni del browser.")); root.append(panel); }
