/**
 * Which record a page is about, read from its path. Pure, so
 * tools/rules.test.mjs pins it.
 *
 * The built-in assistant used to be told only the path — "/applications/clx…"
 * — and had to spend a tool call to learn that meant the Staff PM role at
 * Northwind. The route names the record; the data layer names the thing
 * (src/lib/data/assistant.ts `describePage`), and the model gets both.
 *
 * Settings, admin and print pages name nothing worth reading here.
 */

export type PageRecord =
  | { kind: "application"; id: string }
  | { kind: "interview-day"; id: string }
  | { kind: "company"; id: string }
  | { kind: "contact"; id: string }
  | { kind: "role"; id: string }
  | { kind: "resume"; id: string };

const ID = "([A-Za-z0-9_-]{6,64})";

const ROUTES: { pattern: RegExp; kind: PageRecord["kind"] }[] = [
  { pattern: new RegExp(`^/applications/${ID}/interview/?$`), kind: "interview-day" },
  { pattern: new RegExp(`^/applications/${ID}/?$`), kind: "application" },
  { pattern: new RegExp(`^/crm/companies/${ID}/?$`), kind: "company" },
  { pattern: new RegExp(`^/crm/contacts/${ID}/?$`), kind: "contact" },
  { pattern: new RegExp(`^/me/${ID}/?$`), kind: "role" },
  { pattern: new RegExp(`^/resumes/${ID}/?$`), kind: "resume" },
];

export function recordOnPage(path: string): PageRecord | null {
  const clean = path.split(/[?#]/)[0] ?? "";
  for (const route of ROUTES) {
    const match = route.pattern.exec(clean);
    if (match) return { kind: route.kind, id: match[1]! } as PageRecord;
  }
  return null;
}
