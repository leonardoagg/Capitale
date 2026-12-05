const ITALIAN_AMOUNT = /^-?(?:\d{1,3}(?:\.\d{3})*|\d+)(?:,\d{1,2})?$/;

export function parseEuroToCents(value, { allowNegative = false } = {}) {
  if (typeof value !== "string" && typeof value !== "number") return null;
  const raw = String(value).trim().replace(/\s/g, "");
  if (!ITALIAN_AMOUNT.test(raw)) return null;
  const negative = raw.startsWith("-");
  if (negative && !allowNegative) return null;
  const [whole, fraction = ""] = (negative ? raw.slice(1) : raw).split(",");
  const euro = Number(whole.replace(/\./g, ""));
  const cents = Number((fraction + "00").slice(0, 2));
  const result = euro * 100 + cents;
  if (!Number.isSafeInteger(result)) return null;
  return negative ? -result : result;
}

export function formatEuro(cents, { signDisplay = "auto" } = {}) {
  if (!Number.isSafeInteger(cents)) return "—";
  const { euros, fraction } = splitCents(cents);
  return new Intl.NumberFormat("it-IT", {
    style: "currency",
    currency: "EUR",
    signDisplay: signDisplay === "exceptZero" && cents !== 0 ? "always" : signDisplay,
    useGrouping: "always",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).formatToParts(euros).map((part) => part.type === "fraction" ? fraction : part.value).join("");
}

export function formatEuroInput(cents) {
  if (!Number.isSafeInteger(cents)) return "";
  const { euros, fraction } = splitCents(cents);
  return `${cents < 0 ? "-" : ""}${Math.abs(euros)},${fraction}`;
}

function splitCents(cents) {
  const remainder = cents % 100;
  const euros = (cents - remainder) / 100;
  return {
    euros: euros === 0 && (cents < 0 || Object.is(cents, -0)) ? -0 : euros,
    fraction: String(Math.abs(remainder)).padStart(2, "0")
  };
}

export function sumCents(values) {
  const total = values.reduce((sum, value) => {
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(sum + value)) {
      throw new TypeError("Importo non valido o fuori intervallo sicuro");
    }
    return sum + value;
  }, 0);
  return total;
}
