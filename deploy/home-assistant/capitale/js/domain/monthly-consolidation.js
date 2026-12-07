import { isCivilDate, shiftMonth, todayCivilDate } from "./date.js";
import { calculateMonthlyHistory } from "./movements.js";
import { compareSnapshots } from "./wealth.js";

export function isMonth(value) {
  return typeof value === "string" && isCivilDate(`${value}-01`);
}

export function monthlyWindow(now = new Date()) {
  const currentMonth = todayCivilDate(now).slice(0, 7);
  return { currentMonth, firstActiveMonth: shiftMonth(currentMonth, -2) };
}

export function isActiveMonth(month, { firstActiveMonth, currentMonth }) {
  return month >= firstActiveMonth && month <= currentMonth;
}

export function nextMonthStart(now) {
  return new Date(now.getFullYear(), now.getMonth() + 1, 1);
}

export function planMonthlyConsolidation({ movements, snapshots, plannedMovements, monthlySummaries },
  { firstActiveMonth, currentMonth }, plannedBefore = currentMonth) {
  const consolidated = new Set(monthlySummaries.map(({ id }) => id));
  const expiredMovements = movements.filter(({ date }) => date.slice(0, 7) < firstActiveMonth);
  const snapshotsByMonth = new Map();
  for (const snapshot of snapshots) {
    const month = snapshot.effectiveDate.slice(0, 7);
    if (month >= firstActiveMonth || consolidated.has(month)) continue;
    if (!snapshotsByMonth.has(month)) snapshotsByMonth.set(month, []);
    snapshotsByMonth.get(month).push(snapshot);
  }
  const expiredSnapshots = [];
  for (const photos of snapshotsByMonth.values()) {
    if (photos.length > 2) expiredSnapshots.push(...photos.sort(compareSnapshots).slice(1, -1));
  }
  const expiredPlanned = plannedMovements.filter(({ date }) => date.slice(0, 7) < plannedBefore);
  const deletesData = Boolean(expiredMovements.length || expiredSnapshots.length || expiredPlanned.length);
  return { snapshotMonths: [...snapshotsByMonth.keys()], expiredMovements, expiredSnapshots, expiredPlanned, deletesData };
}

export function summariesForConsolidation({ expiredMovements, snapshotMonths }) {
  const summaries = new Map(snapshotMonths.map((month) => [month, { id: month }]));
  for (const { month, incomeCents, expenseCents } of calculateMonthlyHistory(expiredMovements)) {
    summaries.set(month, { id: month, incomeCents, expenseCents });
  }
  return [...summaries.values()];
}
