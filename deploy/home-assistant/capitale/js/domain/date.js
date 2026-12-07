const CIVIL_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isCivilDate(value) {
  if (typeof value !== "string" || !CIVIL_DATE.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

export function todayCivilDate(now = new Date()) {
  const offsetDate = new Date(now.getTime() - now.getTimezoneOffset() * 60_000);
  return offsetDate.toISOString().slice(0, 10);
}

export function shiftMonth(month, offset) {
  const [year, monthNumber] = month.split("-").map(Number);
  const index = year * 12 + monthNumber - 1 + offset;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String(index % 12 + 1).padStart(2, "0")}`;
}

export function lastCivilDateOfMonth(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return `${month}-${new Date(year, monthNumber, 0).getDate()}`;
}

export function defaultCivilDateForMonth(month, now = new Date()) {
  if (typeof month !== "string" || !/^\d{4}-\d{2}$/.test(month)) throw new TypeError("Mese non valido");
  const [year, monthNumber] = month.split("-").map(Number);
  if (monthNumber < 1 || monthNumber > 12) throw new TypeError("Mese non valido");
  const today = todayCivilDate(now);
  if (today.startsWith(`${month}-`)) return today;
  const lastDay = new Date(year, monthNumber, 0).getDate();
  return `${month}-${String(Math.min(Number(today.slice(-2)), lastDay)).padStart(2, "0")}`;
}

export function formatCivilDate(value) {
  if (!isCivilDate(value)) return "—";
  const [year, month, day] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "short", year: "numeric" })
    .format(new Date(year, month - 1, day));
}
