import { sumCents } from "./money.js";
import { isSafeCents, MOVEMENT_KINDS } from "./validation.js";

export const ASSISTANT_SETTING = "movements.accountAssistant";

export function assistantEnabled(settings) {
  return settings.find(({ key }) => key === ASSISTANT_SETTING)?.value !== false;
}

const ACCOUNT_TYPES = ["checking", "cash"];

export function isAssistantAccount(position) {
  return Boolean(position && (position.status == null || position.status === "active") && ACCOUNT_TYPES.includes(position.type));
}

export function movementFromBalanceEdit(previous, updated) {
  if (!isAssistantAccount(previous) || !isAssistantAccount(updated) ||
      previous.id !== updated.id || previous.type !== updated.type) return null;
  if (!isSafeCents(previous.currentValueCents, { allowNegative: true }) ||
      !isSafeCents(updated.currentValueCents, { allowNegative: true })) return null;
  const deltaCents = updated.currentValueCents - previous.currentValueCents;
  if (!Number.isSafeInteger(deltaCents) || deltaCents === 0) return null;
  return { kind: deltaCents > 0 ? "income" : "expense", amountCents: Math.abs(deltaCents) };
}

export function balanceAfterMovement(currentValueCents, { kind, amountCents }) {
  if (!MOVEMENT_KINDS.includes(kind) || !isSafeCents(amountCents) || amountCents === 0) {
    throw new TypeError("Importo o tipo di movimento non valido.");
  }
  const deltaCents = kind === "income" ? amountCents : -amountCents;
  return { deltaCents, newValueCents: sumCents([currentValueCents, deltaCents]) };
}

export function matchesMovementCategory(category, { kind, expenseType }) {
  return Boolean(category && !category.archived && category.kind === kind &&
    (kind === "income" || category.expenseType === expenseType));
}
