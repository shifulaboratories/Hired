/**
 * Putting a job-search spreadsheet onto the board: a Google Sheet saved as
 * CSV, or a Huntr or Teal export. The parsing is src/lib/csv-import.ts; this
 * file only writes.
 *
 * Additive and matched by the same key every other path uses — employer and
 * role title, archived rows not counted — so importing the same sheet twice
 * adds nothing the second time and nothing already on the board is touched.
 * A dry run does every lookup and no writes, and reports the mapping it chose
 * so a person can correct a column before anything lands.
 */
import { db } from "@/lib/db";
import {
  detectFormat,
  guessMapping,
  mapRows,
  parseCsv,
  stageFrom,
  type ColumnMapping,
  type MappedRow,
  type SpreadsheetFormat,
} from "@/lib/csv-import";
import { applicationKey, createApplication, createContact } from "@/lib/data/pipeline";

/** A sheet longer than this is almost certainly the wrong file. */
export const MAX_IMPORT_ROWS = 2000;

export type SpreadsheetImportReport = {
  format: SpreadsheetFormat;
  dryRun: boolean;
  columns: string[];
  /** Which column fed which field. Pass a corrected copy back as `mapping`. */
  mapping: ColumnMapping;
  /** Columns that fed nothing — worth a look before a real run. */
  unused: string[];
  rows: number;
  created: { applications: number; contacts: number };
  duplicates: { line: number; company: string; roleTitle: string }[];
  problems: { line: number; problem: string }[];
  /** The first few rows as they would be written. */
  preview: { line: number; company: string; roleTitle: string; stage: string; appliedAt: string | null }[];
};

export async function importSpreadsheet(
  userId: string,
  input: { text: string; format?: SpreadsheetFormat; mapping?: ColumnMapping; dryRun?: boolean },
): Promise<SpreadsheetImportReport> {
  const dryRun = input.dryRun ?? false;
  const table = parseCsv(input.text ?? "");
  const columns = table[0] ?? [];
  const format = input.format ?? detectFormat(columns);
  const mapping = guessMapping(columns, input.mapping ?? {});
  const used = new Set(Object.values(mapping));
  const report: SpreadsheetImportReport = {
    format,
    dryRun,
    columns,
    mapping,
    // Teal's two pay columns are read together when nothing else feeds the salary.
    unused: columns.filter(
      (column) =>
        !used.has(column) &&
        column.trim() !== "" &&
        !(!mapping.salaryRange && /^(min|max) salary$/i.test(column.trim())),
    ),
    rows: 0,
    created: { applications: 0, contacts: 0 },
    duplicates: [],
    problems: [],
    preview: [],
  };
  if (columns.length === 0) {
    report.problems.push({ line: 1, problem: "The text has no header row. Paste the sheet with its column names." });
    return report;
  }
  if (!mapping.company || !mapping.roleTitle) {
    report.problems.push({
      line: 1,
      problem: `No column was recognised as the ${!mapping.company ? "company" : "role title"}. Pass mapping to name it.`,
    });
    return report;
  }

  const rows = mapRows(table, mapping);
  report.rows = rows.length;
  if (rows.length > MAX_IMPORT_ROWS) {
    report.problems.push({
      line: 1,
      problem: `${rows.length} rows is more than the ${MAX_IMPORT_ROWS} one import takes. Split the sheet.`,
    });
    return report;
  }

  // Archive filter, spelled by hand: an archived twin is not a duplicate.
  const existing = await db.application.findMany({
    where: { userId, archivedAt: null },
    select: { roleTitle: true, company: { select: { name: true } } },
  });
  const seen = new Set(existing.map((row) => applicationKey(row.company.name, row.roleTitle)));
  const contacts = await db.contact.findMany({
    where: { userId, archivedAt: null },
    select: { name: true, email: true },
  });
  const knownPeople = new Set(contacts.flatMap((person) => [person.email.toLowerCase(), person.name.toLowerCase()]).filter(Boolean));

  for (const row of rows) {
    const company = row.company ?? "";
    const roleTitle = row.roleTitle ?? "";
    if (!company || !roleTitle) {
      report.problems.push({ line: row.line, problem: `No ${!company ? "company" : "role title"} on this row.` });
      continue;
    }
    const key = applicationKey(company, roleTitle);
    if (seen.has(key)) {
      report.duplicates.push({ line: row.line, company, roleTitle });
      continue;
    }
    seen.add(key);
    const stage = stageFrom(row.stage ?? "");
    const appliedAt = readDate(row.appliedAt);
    if (row.appliedAt && !appliedAt) {
      report.problems.push({ line: row.line, problem: `Could not read "${row.appliedAt}" as a date; left it blank.` });
    }
    if (report.preview.length < 5) {
      report.preview.push({ line: row.line, company, roleTitle, stage, appliedAt: appliedAt?.toISOString().slice(0, 10) ?? null });
    }
    report.created.applications += 1;
    const person = personFrom(row, knownPeople);
    if (person) report.created.contacts += 1;
    if (dryRun) continue;

    const application = await createApplication(userId, {
      company,
      roleTitle,
      stage,
      jobUrl: row.jobUrl,
      location: row.location,
      workMode: row.workMode,
      salaryRange: row.salaryRange,
      notes: notesFor(row),
      jobDescription: row.jobDescription,
      appliedAt,
    });
    if (person) {
      await createContact(userId, {
        name: person.name,
        email: person.email,
        companyIds: [application.companyId],
        applicationId: application.id,
      });
    }
  }
  return report;
}

/** Spreadsheet dates: ISO, US slashes, or anything Date reads. A year is required. */
function readDate(value: string | undefined): Date | null {
  const text = value?.trim();
  if (!text) return null;
  const us = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (us) {
    const year = Number(us[3]) < 100 ? 2000 + Number(us[3]) : Number(us[3]);
    const date = new Date(Date.UTC(year, Number(us[1]) - 1, Number(us[2]), 12));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  if (!/\d{4}/.test(text)) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function personFrom(row: MappedRow, known: Set<string>) {
  const email = row.contactEmail?.includes("@") ? row.contactEmail.trim() : "";
  const name = row.contactName?.trim() || (email ? email.split("@")[0] : "");
  if (!name) return null;
  const keys = [email.toLowerCase(), name.toLowerCase()].filter(Boolean);
  if (keys.some((key) => known.has(key))) return null;
  keys.forEach((key) => known.add(key));
  return { name, email };
}

/** A sheet's status words carry meaning the six stages lose; keep them in the notes. */
function notesFor(row: MappedRow) {
  const parts = [row.notes ?? ""];
  if (row.stage && stageFrom(row.stage) === "WISHLIST" && !/^(wishlist|saved|bookmarked)$/i.test(row.stage.trim())) {
    parts.push(`Imported status: ${row.stage}`);
  }
  return parts.filter(Boolean).join("\n\n");
}
