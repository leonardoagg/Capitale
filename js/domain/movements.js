import { sumCents } from "./money.js";

const EXPENSE_TYPES = ["fixed", "variable", "extraordinary"];

export function calculateMonthlySummary(movements, month) {
  const selected = movements.filter((movement) => movement.date.startsWith(`${month}-`));
  const incomeCents = sumCents(selected.filter((movement) => movement.kind === "income").map((movement) => movement.amountCents));
  const expenseCents = sumCents(selected.filter((movement) => movement.kind === "expense").map((movement) => movement.amountCents));
  const byExpenseType = Object.fromEntries(EXPENSE_TYPES.map((type) => [type, sumCents(selected.filter((movement) => movement.kind === "expense" && movement.expenseType === type).map((movement) => movement.amountCents))]));
  return { incomeCents, expenseCents, balanceCents: incomeCents - expenseCents, byExpenseType, movements: selected };
}

export function calculateMonthlyHistory(movements) {
  const months = new Map();
  for (const movement of movements) {
    const month = movement.date.slice(0, 7);
    const totals = months.get(month) ?? { month, incomeCents: 0, expenseCents: 0 };
    if (movement.kind === "income") totals.incomeCents += movement.amountCents;
    if (movement.kind === "expense") totals.expenseCents += movement.amountCents;
    months.set(month, totals);
  }
  return [...months.values()].sort((left, right) => left.month.localeCompare(right.month)).map((totals) => ({ ...totals, balanceCents: totals.incomeCents - totals.expenseCents }));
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
