import { sumCents } from "./money.js";

const INVESTMENT_TYPES = new Set(["etf", "bond"]);
const LIQUIDITY_TYPES = new Set(["checking", "deposit", "cash"]);

export const WEALTH_TYPE_LABELS = Object.freeze({ checking: "Conti correnti", deposit: "Conti deposito", cash: "Contanti", etf: "ETF", bond: "Obbligazioni" });

export function compareSnapshots(left, right) {
  return `${left.effectiveDate}${left.createdAt ?? ""}${left.id}`.localeCompare(`${right.effectiveDate}${right.createdAt ?? ""}${right.id}`);
}

export function latestSnapshotForDate(snapshots, effectiveDate) {
  return snapshots.filter((snapshot) => snapshot.effectiveDate === effectiveDate)
    .sort((left, right) => compareSnapshots(right, left))[0];
}

export function snapshotItemsFor(snapshotId, positions, createId) {
  return positions.map((position) => ({
    id: createId(),
    snapshotId,
    positionId: position.id,
    type: position.type,
    name: position.name,
    valueCents: position.currentValueCents,
    investedCapitalCents: position.investedCapitalCents ?? null,
    depositType: position.depositType ?? null,
    valuedOn: position.valuedOn
  }));
}

export function calculateWealthSummary(positions) {
  const active = positions.filter((position) => position.status !== "archived");
  const totalCents = sumCents(active.map((position) => position.currentValueCents));
  const liquidity = active.filter((position) => LIQUIDITY_TYPES.has(position.type));
  const investments = active.filter((position) => INVESTMENT_TYPES.has(position.type));
  const lockedDepositCents = sumCents(liquidity
    .filter((position) => position.type === "deposit" && position.depositType === "locked")
    .map((position) => position.currentValueCents));
  const liquidityCents = sumCents(liquidity.map((position) => position.currentValueCents));
  const investmentValueCents = sumCents(investments.map((position) => position.currentValueCents));
  const investedCapitalCents = sumCents(investments.map((position) => position.investedCapitalCents ?? 0));
  const unrealizedGainCents = investmentValueCents - investedCapitalCents;
  return {
    totalCents,
    liquidityCents,
    immediatelyAvailableCents: liquidityCents - lockedDepositCents,
    lockedDepositCents,
    investmentValueCents,
    investedCapitalCents,
    unrealizedGainCents,
    unrealizedGainPercent: investedCapitalCents > 0 ? (unrealizedGainCents / investedCapitalCents) * 100 : null
  };
}

export function calculateInvestmentGain(position) {
  if (!INVESTMENT_TYPES.has(position.type)) return null;
  const capital = position.investedCapitalCents ?? 0;
  const gainCents = position.currentValueCents - capital;
  return { gainCents, percent: capital > 0 ? (gainCents / capital) * 100 : null };
}

export function calculateWealthHistory(snapshots, snapshotItems) {
  const latestByDate = new Map();
  for (const snapshot of snapshots) {
    const current = latestByDate.get(snapshot.effectiveDate);
    if (!current || `${snapshot.createdAt}${snapshot.id}` > `${current.createdAt}${current.id}`) latestByDate.set(snapshot.effectiveDate, snapshot);
  }
  return [...latestByDate.values()].sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate)).map((snapshot) => ({ id: snapshot.id, effectiveDate: snapshot.effectiveDate, totalCents: sumCents(snapshotItems.filter((item) => item.snapshotId === snapshot.id).map((item) => item.valueCents)) }));
}

export function calculateWealthVariation(history) {
  if (!Array.isArray(history) || history.length < 2) return null;
  const reference = history[0];
  const latest = history.at(-1);
  const differenceCents = latest.totalCents - reference.totalCents;
  return {
    referenceDate: reference.effectiveDate,
    latestDate: latest.effectiveDate,
    differenceCents,
    percent: reference.totalCents > 0 ? (differenceCents / reference.totalCents) * 100 : null
  };
}

export function calculateWealthAllocation(positions) {
  const totals = new Map();
  for (const position of positions.filter((item) => item.status !== "archived")) totals.set(position.type, (totals.get(position.type) ?? 0) + position.currentValueCents);
  const values = [...totals.entries()].map(([type, valueCents]) => ({ type, valueCents }));
  const totalCents = sumCents(values.map((item) => item.valueCents));
  if (totalCents <= 0 || values.some((item) => item.valueCents < 0)) return null;
  return values.map((item) => ({ ...item, percent: item.valueCents / totalCents * 100 }));
}

export function filterWealthHistory(history, range, lastDate = history.at(-1)?.effectiveDate) {
  if (range === "all" || !history.length) return history;
  const months = { "1m": 1, "3m": 3, "6m": 6, "1y": 12 };
  const end = new Date(`${lastDate}T12:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() - months[range]);
  const threshold = end.toISOString().slice(0, 10);
  return history.filter((point) => point.effectiveDate >= threshold);
}

export function calculateInvestmentHistory(snapshots, snapshotItems) {
  return investmentSnapshots(snapshots, snapshotItems).map(({ point }) => point);
}

function investmentSnapshots(snapshots, snapshotItems) {
  const latestByDate = new Map();
  for (const snapshot of snapshots) {
    const current = latestByDate.get(snapshot.effectiveDate);
    if (!current || `${snapshot.createdAt}${snapshot.id}` > `${current.createdAt}${current.id}`) latestByDate.set(snapshot.effectiveDate, snapshot);
  }
  return [...latestByDate.values()].sort((left, right) => left.effectiveDate.localeCompare(right.effectiveDate)).map((snapshot) => {
    const investments = snapshotItems.filter((item) => item.snapshotId === snapshot.id && INVESTMENT_TYPES.has(item.type));
    const point = {
      effectiveDate: snapshot.effectiveDate,
      valueCents: sumCents(investments.map((item) => item.valueCents)),
      investedCapitalCents: sumCents(investments.map((item) => item.investedCapitalCents ?? 0))
    };
    return { point, hasInvestments: investments.length > 0 };
  });
}

export function calculateInvestmentPerformance(history) {
  if (!Array.isArray(history) || !history.length) return null;
  const latest = history.at(-1);
  const first = history[0];
  const gainCents = latest.valueCents - latest.investedCapitalCents;
  return {
    valueCents: latest.valueCents,
    investedCapitalCents: latest.investedCapitalCents,
    gainCents,
    gainPercent: latest.investedCapitalCents > 0 ? gainCents / latest.investedCapitalCents * 100 : null,
    periodChangeCents: history.length > 1 ? latest.valueCents - first.valueCents : null,
    referenceDate: history.length > 1 ? first.effectiveDate : null
  };
}

export function calculateInvestmentAnalysis(snapshots, snapshotItems, range = "all") {
  const observations = investmentSnapshots(snapshots, snapshotItems);
  const latest = observations.at(-1)?.point;
  const allHistory = observations.filter(({ hasInvestments }) => hasInvestments).map(({ point }) => point);
  const history = filterWealthHistory(allHistory, range, latest?.effectiveDate);
  const current = calculateInvestmentPerformance(latest ? [latest] : []);
  const period = calculateInvestmentPerformance(history);
  return { history, current, period, hasInvestmentHistory: allHistory.length > 0 };
}
