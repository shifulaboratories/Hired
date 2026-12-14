/**
 * An advertised pay range, read out of the free text a posting or a person wrote.
 *
 * Pure text, no database and no userId, so tools/rules.test.mjs can pin it and
 * the feed, the salary picture and the plan's floor all read a range the same
 * way. Postings write money every way there is — "$120k–$150k", "USD 120000–
 * 150000 / per-year-salary" off a Lever feed, "£45,000 - £55,000 a year",
 * "$55/hr" — and three parsers would mean three answers to "is this above my
 * floor", which is the one question this exists to answer.
 *
 * It reads; it never guesses. No currency on the page means an empty currency
 * rather than a dollar sign somebody assumed, and the picture refuses to put
 * two currencies in one row.
 */

export type SalaryPeriod = "year" | "month" | "week" | "hour";

export type ParsedSalary = {
  /** As written, in the period written. */
  min: number;
  max: number;
  /** ISO code, or "" when the text names none. */
  currency: string;
  period: SalaryPeriod;
  /** Both ends as a year's pay, for comparing a $60/hr contract with a salary. */
  annualMin: number;
  annualMax: number;
};

const ISO = [
  "USD",
  "CAD",
  "GBP",
  "EUR",
  "AUD",
  "NZD",
  "CHF",
  "SEK",
  "NOK",
  "DKK",
  "INR",
  "SGD",
  "JPY",
  "PLN",
  "BRL",
  "MXN",
  "ILS",
  "HKD",
  "ZAR",
];

/** What a year is in each period. 2080 is forty hours times fifty-two weeks. */
const PER_YEAR: Record<SalaryPeriod, number> = {
  year: 1,
  month: 12,
  week: 52,
  hour: 2080,
};

function currencyOf(text: string): string {
  const upper = text.toUpperCase();
  for (const code of ISO) {
    if (new RegExp(`\\b${code}\\b`).test(upper)) return code;
  }
  if (/\bC\$|\bCA\$/.test(text)) return "CAD";
  if (/\bA\$|\bAU\$/.test(text)) return "AUD";
  if (/\bS\$/.test(text)) return "SGD";
  if (text.includes("£")) return "GBP";
  if (text.includes("€")) return "EUR";
  if (text.includes("₹")) return "INR";
  if (text.includes("¥")) return "JPY";
  if (text.includes("$")) return "USD";
  return "";
}

function periodOf(text: string): SalaryPeriod | null {
  const lower = text.toLowerCase();
  if (/\b(per[- ]?hour|hourly|an hour|\/\s*h(ou)?r|per-hour|hr\b)/.test(lower))
    return "hour";
  if (/\b(per[- ]?month|monthly|a month|\/\s*mo(nth)?\b|per-month)/.test(lower))
    return "month";
  if (/\b(per[- ]?week|weekly|a week|\/\s*wk\b|per-week)/.test(lower))
    return "week";
  if (
    /\b(per[- ]?year|yearly|annual(ly)?|a year|\/\s*y(ea)?r|per-year|p\.?a\.?)\b/.test(
      lower,
    )
  )
    return "year";
  return null;
}

/**
 * The first two amounts in a piece of text, with "k" and "m" applied.
 *
 * A trailing k on the second number of a range carries back to a bare first
 * one, because "120-150k" means 120,000 to 150,000 and never 120 to 150,000.
 */
function amountsIn(text: string): number[] {
  const out: { value: number; suffixed: boolean }[] = [];
  const pattern =
    /(\d{1,3}(?:[,\s.]\d{3})+|\d+(?:\.\d+)?)\s*([kKmM])?(?![\w])/g;
  for (const match of text.matchAll(pattern)) {
    const raw = match[1];
    // "120.000" in a European posting is a thousands separator, not a decimal:
    // three digits after a single dot is never cents.
    const grouped = /^\d{1,3}(?:[,\s.]\d{3})+$/.test(raw);
    let value = grouped ? Number(raw.replace(/[,\s.]/g, "")) : Number(raw);
    if (!Number.isFinite(value)) continue;
    const suffix = match[2]?.toLowerCase();
    if (suffix === "k") value *= 1_000;
    if (suffix === "m") value *= 1_000_000;
    out.push({ value, suffixed: Boolean(suffix) });
    if (out.length === 2) break;
  }
  if (
    out.length === 2 &&
    out[1].suffixed &&
    !out[0].suffixed &&
    out[0].value < 1_000
  ) {
    out[0].value *= out[1].value >= 1_000_000 ? 1_000_000 : 1_000;
  }
  return out.map((row) => row.value).filter((value) => value > 0);
}

export function parseSalary(
  text: string | null | undefined,
): ParsedSalary | null {
  const clean = (text ?? "").trim();
  if (!clean) return null;
  const amounts = amountsIn(clean);
  if (amounts.length === 0) return null;
  const min = Math.min(...amounts);
  const max = Math.max(...amounts);
  // A bare "$55" with no period is hourly pay far more often than a salary
  // nobody would write without its thousands.
  const period = periodOf(clean) ?? (max < 500 ? "hour" : "year");
  // Nothing anybody is paid a year is under a thousand. "3 days a week" is
  // not a salary.
  if (min * PER_YEAR[period] < 1_000) return null;
  return {
    min,
    max,
    currency: currencyOf(clean),
    period,
    annualMin: Math.round(min * PER_YEAR[period]),
    annualMax: Math.round(max * PER_YEAR[period]),
  };
}

/** 145000 → "145k". For one line in a card or a digest, not a contract. */
export function shortMoney(value: number, currency = ""): string {
  const symbol =
    currency === "USD"
      ? "$"
      : currency === "GBP"
        ? "£"
        : currency === "EUR"
          ? "€"
          : "";
  const body =
    value >= 1_000_000
      ? `${(value / 1_000_000).toFixed(value % 1_000_000 === 0 ? 0 : 1)}m`
      : value >= 1_000
        ? `${Math.round(value / 1_000)}k`
        : String(value);
  return symbol ? `${symbol}${body}` : currency ? `${currency} ${body}` : body;
}

/** The middle value of a list. Empty in, null out. */
export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[mid]
    : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/**
 * A title as a group key: lower case, punctuation gone, a trailing level
 * number ("Engineer II", "PM 3") dropped. Seniority words stay, because a
 * senior and a staff engineer are paid differently and folding them together
 * would make the picture lie about both.
 */
export function titleFamily(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/\(.*?\)/g, " ")
      // "Senior Engineer - Platform" and "Senior Engineer, Payments" are one
      // family; "Front-end Engineer" keeps its hyphen.
      .replace(/(\s[–—\-|/]\s|,).*$/, " ")
      .replace(/\b(i{1,3}|iv|v|[1-5])\b/g, " ")
      .replace(/[^a-z0-9+# ]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  );
}
