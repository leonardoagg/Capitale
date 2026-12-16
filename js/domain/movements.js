import { sumCents } from "./money.js";

const EXPENSE_TYPES = ["fixed", "variable", "extraordinary"];

export function calculateMonthlySummary(movements, month, consolidated) {
  if (consolidated) {
    const { incomeCents = null, expenseCents = null } = consolidated;
    return { incomeCents, expenseCents, balanceCents: incomeCents === null ? null : incomeCents - expenseCents, byExpenseType: null, movements: [] };
  }
  const selected = movements.filter((movement) => movement.date.startsWith(`${month}-`));
  const incomeCents = sumCents(selected.filter((movement) => movement.kind === "income").map((movement) => movement.amountCents));
  const expenseCents = sumCents(selected.filter((movement) => movement.kind === "expense").map((movement) => movement.amountCents));
  const byExpenseType = Object.fromEntries(EXPENSE_TYPES.map((type) => [type, sumCents(selected.filter((movement) => movement.kind === "expense" && movement.expenseType === type).map((movement) => movement.amountCents))]));
  return { incomeCents, expenseCents, balanceCents: incomeCents - expenseCents, byExpenseType, movements: selected };
}

export function calculateMonthlyHistory(movements, consolidated = []) {
  const summaries = new Map(Array.from(consolidated, (summary) => [summary.id, summary]));
  const months = new Map();
  for (const movement of movements) {
    const month = movement.date.slice(0, 7);
    if (summaries.has(month)) continue;
    const totals = months.get(month) ?? { month, incomeCents: 0, expenseCents: 0 };
    if (movement.kind === "income") totals.incomeCents = sumCents([totals.incomeCents, movement.amountCents]);
    if (movement.kind === "expense") totals.expenseCents = sumCents([totals.expenseCents, movement.amountCents]);
    months.set(month, totals);
  }
  for (const { id, incomeCents, expenseCents } of summaries.values()) {
    if (incomeCents !== undefined) months.set(id, { month: id, incomeCents, expenseCents });
  }
  return [...months.values()].sort((left, right) => left.month.localeCompare(right.month)).map((totals) => ({ ...totals, balanceCents: totals.incomeCents - totals.expenseCents }));
}

export function monthlyBalanceYears(history, currentMonth) {
  const currentYear = Number(currentMonth.slice(0, 4));
  const firstYear = Math.min(Number(history[0]?.month.slice(0, 4) ?? currentYear), currentYear);
  return Array.from({ length: currentYear - firstYear + 1 }, (_, index) => String(currentYear - index).padStart(4, "0"));
}

export function calculateMonthlyBalancePeriod(history, period, currentMonth) {
  const firstMonth = history[0]?.month;
  if (!firstMonth || firstMonth > currentMonth) {
    return { months: [], incomeCents: 0, expenseCents: 0, totalCents: 0, averageCents: null };
  }

  const currentYear = currentMonth.slice(0, 4);
  const monthCount = { last1: 12, last2: 24, last3: 36 }[period];
  let start = period === "all" ? firstMonth : `${period}-01`;
  if (monthCount) {
    const startDate = new Date(`${currentMonth}-01T00:00:00Z`);
    startDate.setUTCMonth(startDate.getUTCMonth() - monthCount + 1);
    start = startDate.toISOString().slice(0, 7);
  }
  const end = /^\d{4}$/.test(period) && period < currentYear ? `${period}-12` : currentMonth;
  const balances = new Map(history.map(({ month, balanceCents }) => [month, balanceCents]));
  const months = [];
  let coveredMonths = 0;
  let [year, monthNumber] = start.split("-").map(Number);
  for (let month = start; month <= end;) {
    months.push({ month, balanceCents: balances.get(month) ?? null });
    if (month >= firstMonth) coveredMonths++;
    if (monthNumber === 12) {
      year++;
      monthNumber = 0;
    }
    monthNumber++;
    month = `${String(year).padStart(4, "0")}-${String(monthNumber).padStart(2, "0")}`;
  }

  const totalCents = sumCents(months.map(({ balanceCents }) => balanceCents ?? 0));
  const selected = history.filter(({ month }) => month >= start && month <= end);
  const incomeCents = sumCents(selected.map((month) => month.incomeCents));
  const expenseCents = sumCents(selected.map((month) => month.expenseCents));
  const averageMagnitude = coveredMonths ? Math.round(Math.abs(totalCents) / coveredMonths) : null;
  const averageCents = totalCents < 0 && averageMagnitude ? -averageMagnitude : averageMagnitude;
  return { months, incomeCents, expenseCents, totalCents, averageCents };
}

// Raggruppa solo i mesi già inclusi dal filtro, anche per gli anni incompleti.
export function annualBalances(months) {
  const rows = [];
  for (const { month, balanceCents } of months) {
    const year = month.slice(0, 4);
    if (rows.at(-1)?.year !== year) {
      rows.push({ year, start: month, end: month, balanceCents: null });
    }
    const row = rows.at(-1);
    row.end = month;
    if (balanceCents !== null) row.balanceCents = sumCents([row.balanceCents ?? 0, balanceCents]);
  }
  return rows;
}

export function calculatePlannedMonthlySummary(movements, month) {
  const summary = calculateMonthlySummary(movements, month);
  return { incomeCents: summary.incomeCents, expenseCents: summary.expenseCents, netCents: summary.balanceCents, movements: summary.movements };
}

export function calculateMonthlyProjection(movements, plannedMovements, month) {
  const registered = calculateMonthlySummary(movements, month);
  const planned = calculatePlannedMonthlySummary(plannedMovements, month);
  return { registeredBalanceCents: registered.balanceCents, plannedNetCents: planned.netCents, projectedBalanceCents: registered.balanceCents + planned.netCents };
}

export function recurringDateForMonth(month, dayOfMonth) {
  if (!/^\d{4}-\d{2}$/.test(month) || !Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) throw new TypeError("Mese o giorno ricorrente non valido");
  const [year, monthNumber] = month.split("-").map(Number);
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return `${month}-${String(Math.min(dayOfMonth, lastDay)).padStart(2, "0")}`;
}

export function plannedInstanceFromTemplate(template, month, { id, now, occurrenceKey = `${template.id}:${month}` } = {}) {
  return { id, kind: template.kind, amountCents: template.amountCents, categoryId: template.categoryId, ...(template.kind === "expense" ? { expenseType: template.expenseType } : {}), date: recurringDateForMonth(month, template.dayOfMonth), description: template.description, recurringTemplateId: template.id, recurrenceMonth: month, occurrenceKey, createdAt: now, updatedAt: now };
}
