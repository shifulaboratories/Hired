/**
 * Reading a job-search spreadsheet: a Google Sheet saved as CSV, or the CSV
 * that Huntr or Teal export.
 *
 * Most people arrive with one of those, and the switching cost is retyping it.
 * This is the pure half — parse, recognise the columns, read a status — so
 * tools/rules.test.mjs can pin it without a database. The writing half is
 * src/lib/data/spreadsheet-import.ts.
 *
 * Columns are recognised by NAME, not position, through a list of the
 * spellings people and those two apps actually use. Nothing here is a promise
 * about a vendor's export format: they change, so every import reports the
 * mapping it chose and a dry run shows it before anything is written, and a
 * caller can pass its own mapping to override any column.
 */

export const IMPORT_FIELDS = [
  "company",
  "roleTitle",
  "stage",
  "jobUrl",
  "location",
  "workMode",
  "salaryRange",
  "appliedAt",
  "notes",
  "jobDescription",
  "contactName",
  "contactEmail",
] as const;

export type ImportField = (typeof IMPORT_FIELDS)[number];
export type ColumnMapping = Partial<Record<ImportField, string>>;
export type SpreadsheetFormat = "csv" | "huntr" | "teal";

/** RFC 4180-ish: quoted fields, doubled quotes, commas and newlines inside quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const input = text.replace(/^﻿/, "");
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => cell.trim() !== ""));
}

const norm = (header: string) => header.trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The spellings each field goes by, most specific first. */
const SYNONYMS: Record<ImportField, string[]> = {
  company: ["company", "company name", "employer", "organization", "organisation"],
  roleTitle: ["job title", "title", "role", "position", "job position", "job", "role title"],
  stage: ["status", "stage", "list", "list name", "pipeline stage", "state"],
  jobUrl: ["url", "job url", "link", "job link", "posting", "posting url", "job posting url"],
  location: ["location", "city", "where"],
  workMode: ["remote", "work mode", "workplace", "workplace type", "remote hybrid onsite"],
  salaryRange: ["salary", "salary range", "compensation", "pay", "comp"],
  appliedAt: ["date applied", "applied", "applied on", "applied date", "application date", "date"],
  notes: ["notes", "note", "comments", "comment"],
  jobDescription: ["description", "job description"],
  contactName: ["contact", "contact name", "recruiter", "hiring manager", "referral"],
  contactEmail: ["contact email", "recruiter email", "email"],
};

/** Teal and Huntr say who they are through columns nobody else uses. */
export function detectFormat(headers: string[]): SpreadsheetFormat {
  const names = new Set(headers.map(norm));
  if (names.has("excitement") || names.has("job position") || (names.has("min salary") && names.has("max salary"))) {
    return "teal";
  }
  if (names.has("list name") || names.has("board") || names.has("huntr")) return "huntr";
  return "csv";
}

/**
 * Which column feeds which field. An explicit mapping wins column by column;
 * everything else is matched by name. A column is used once.
 */
export function guessMapping(headers: string[], explicit: ColumnMapping = {}): ColumnMapping {
  const mapping: ColumnMapping = {};
  const taken = new Set<string>();
  const byNorm = new Map(headers.map((header) => [norm(header), header]));
  for (const field of IMPORT_FIELDS) {
    const wanted = explicit[field];
    if (wanted && headers.includes(wanted)) {
      mapping[field] = wanted;
      taken.add(wanted);
    }
  }
  for (const field of IMPORT_FIELDS) {
    if (mapping[field] || explicit[field]) continue;
    for (const name of SYNONYMS[field]) {
      const header = byNorm.get(name);
      if (header && !taken.has(header)) {
        mapping[field] = header;
        taken.add(header);
        break;
      }
    }
  }
  // Teal splits pay into two columns; join them rather than drop one.
  return mapping;
}

/** A spreadsheet status, read as one of the six stages. Unknown words are WISHLIST. */
export function stageFrom(value: string): "WISHLIST" | "APPLIED" | "INTERVIEWING" | "OFFER" | "ACCEPTED" | "LOST" {
  const text = value.trim().toLowerCase();
  if (!text) return "WISHLIST";
  if (/(accept|hired|signed)/.test(text)) return "ACCEPTED";
  if (/(offer|negotiat)/.test(text)) return "OFFER";
  if (/(interview|screen|onsite|on-site|phone|final|round|assessment|take.?home)/.test(text)) return "INTERVIEWING";
  if (/(reject|declin|withdr|ghost|closed|archiv|no response|not selected|dead|lost|pass)/.test(text)) return "LOST";
  if (/(applied|submitted|sent)/.test(text)) return "APPLIED";
  return "WISHLIST";
}

export type MappedRow = Partial<Record<ImportField, string>> & { line: number };

/** Every data row, through the mapping. Rows with neither a company nor a title are dropped. */
export function mapRows(rows: string[][], mapping: ColumnMapping): MappedRow[] {
  const [headers, ...data] = rows;
  if (!headers) return [];
  const index = new Map(headers.map((header, at) => [header, at]));
  const minSalary = headers.findIndex((header) => norm(header) === "min salary");
  const maxSalary = headers.findIndex((header) => norm(header) === "max salary");
  const out: MappedRow[] = [];
  data.forEach((cells, at) => {
    const row: MappedRow = { line: at + 2 };
    for (const field of IMPORT_FIELDS) {
      const column = mapping[field];
      if (!column) continue;
      const value = (cells[index.get(column) ?? -1] ?? "").trim();
      if (value) row[field] = value;
    }
    if (!row.salaryRange && minSalary >= 0) {
      const low = (cells[minSalary] ?? "").trim();
      const high = maxSalary >= 0 ? (cells[maxSalary] ?? "").trim() : "";
      if (low || high) row.salaryRange = [low, high].filter(Boolean).join(" – ");
    }
    if (row.company || row.roleTitle) out.push(row);
  });
  return out;
}
