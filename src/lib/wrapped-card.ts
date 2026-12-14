/**
 * A year of a job search on one card, the size people post.
 *
 * Pure and import-free, like resume-lint.ts, so tools/rules.test.mjs can pin it
 * and the share route can draw it without a browser. The PNG is this same SVG
 * through the headless Chromium the funnel image already uses.
 *
 * What it will not put on the card is the point of it. No company, no role, no
 * person — the same promise the funnel image makes — unless the owner asks for
 * the one company they accepted, which is theirs to announce. Every number is a
 * count of their own records; a rate under the shared minimum basis is left
 * off rather than shown as a confident 100% of two.
 */

export type WrappedStats = {
  year: number;
  /** Applications sent in the year. */
  applied: number;
  /** Of those, how many got at least one interview. */
  interviewed: number;
  /** Interview rounds held in the year, across every application. */
  rounds: number;
  /** Applications from the year that reached an offer. */
  offers: number;
  /** interviewed / applied as a whole percent, or null on too small a basis. */
  responseRate: number | null;
  /** Distinct companies applied to. */
  companies: number;
  /** The month with most applications sent, "March". Empty when there were none. */
  busiestMonth: string;
  /** The accepted company, only when the owner asked to name it. */
  acceptedAt: string;
  /** Whether an offer was accepted in the year, named or not. */
  accepted: boolean;
};

export const WRAPPED_WIDTH = 1080;
export const WRAPPED_HEIGHT = 1350;

const esc = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/** The headline: what happened, in one line. */
export function wrappedHeadline(stats: WrappedStats): string {
  if (stats.accepted) return stats.acceptedAt ? `Signed with ${stats.acceptedAt}.` : "Signed an offer.";
  if (stats.offers > 0) return `${plural(stats.offers, "offer")} on the table.`;
  if (stats.interviewed > 0) return `${plural(stats.interviewed, "company", "companies")} wanted to talk.`;
  return "Still going.";
}

/** The rows of the card, in order. Exported so the test can read them without parsing SVG. */
export function wrappedRows(stats: WrappedStats): { value: string; label: string }[] {
  const rows = [
    { value: stats.applied.toLocaleString("en-US"), label: stats.applied === 1 ? "application sent" : "applications sent" },
    { value: stats.companies.toLocaleString("en-US"), label: stats.companies === 1 ? "company" : "companies" },
    { value: stats.rounds.toLocaleString("en-US"), label: stats.rounds === 1 ? "interview round" : "interview rounds" },
  ];
  if (stats.responseRate !== null) rows.push({ value: `${stats.responseRate}%`, label: "got an interview" });
  rows.push({ value: stats.offers.toLocaleString("en-US"), label: stats.offers === 1 ? "offer" : "offers" });
  return rows;
}

export function wrappedSvg(stats: WrappedStats): string {
  const W = WRAPPED_WIDTH;
  const H = WRAPPED_HEIGHT;
  const rows = wrappedRows(stats);
  const top = 440;
  const step = 150;

  const rowSvg = rows
    .map((row, i) => {
      const y = top + i * step;
      return `<text x="96" y="${y}" font-size="96" font-weight="600" fill="#0F1115">${esc(row.value)}</text>
  <text x="96" y="${y + 40}" font-size="30" fill="#5B6170">${esc(row.label)}</text>`;
    })
    .join("\n  ");

  const headline = wrappedHeadline(stats);
  // A company name makes the line as long as the company's; shrink rather than
  // run off the card.
  const headlineSize = headline.length > 34 ? 44 : headline.length > 24 ? 56 : 72;
  const footnote = stats.busiestMonth ? `Busiest month: ${stats.busiestMonth}.` : "";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="Inter, ui-sans-serif, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif">
  <title>${esc(`My ${stats.year} job search`)}</title>
  <rect width="${W}" height="${H}" fill="#F4F5F6"/>
  <rect x="48" y="48" width="${W - 96}" height="${H - 96}" rx="40" fill="#FFFFFF"/>
  <text x="96" y="180" font-size="34" letter-spacing="4" fill="#5B6170">MY ${stats.year} JOB SEARCH</text>
  <text x="96" y="290" font-size="${headlineSize}" font-weight="600" fill="#0F1115">${esc(headline)}</text>
  ${rowSvg}
  <text x="96" y="${H - 150}" font-size="28" fill="#5B6170">${esc(footnote)}</text>
  <g transform="translate(96 ${H - 118})">
    <rect width="40" height="40" rx="10" fill="#F4F5F6"/>
    <rect x="10" y="10.6" width="8.1" height="4.4" rx="1" fill="#191A1E"/>
    <rect x="10" y="17.8" width="14" height="4.4" rx="1" fill="#191A1E"/>
    <rect x="10" y="25" width="20" height="4.4" rx="1" fill="#191A1E"/>
  </g>
  <text x="152" y="${H - 89}" font-size="28" font-weight="600" fill="#0F1115">hired.tools</text>
</svg>`;
}
