"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FileSpreadsheetIcon, LoaderCircleIcon, UploadIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { IMPORT_FIELDS, type ColumnMapping, type ImportField } from "@/lib/csv-import";
import { STAGE_LABEL } from "@/lib/stages";
import { importSpreadsheetAction } from "@/server/actions-mcp";
import { cn } from "@/lib/utils";

type Report = Awaited<ReturnType<typeof importSpreadsheetAction>>;

const FIELD_LABEL: Record<ImportField, string> = {
  company: "Company",
  roleTitle: "Role",
  stage: "Stage",
  jobUrl: "Posting link",
  location: "Location",
  workMode: "Remote or on-site",
  salaryRange: "Salary",
  appliedAt: "Date applied",
  notes: "Notes",
  jobDescription: "Job description",
  contactName: "Contact name",
  contactEmail: "Contact email",
};

const FORMAT_LABEL: Record<Report["format"], string> = {
  csv: "a spreadsheet",
  huntr: "a Huntr export",
  teal: "a Teal export",
};

/**
 * A header no sheet has. `guessMapping` fills any field the caller left
 * blank, so "this sheet has no salary column" has to be said as a column
 * name that matches nothing, or the guess comes straight back.
 */
const NONE = "\u0000none";

/**
 * Copying cells out of Google Sheets or Excel puts tab-separated text on the
 * clipboard, and the importer reads CSV. Turn one into the other here rather
 * than teach the parser a second dialect: a tab in the header line and no
 * comma means it came from a grid.
 */
function asCsv(text: string): string {
  const header = text.split(/\r?\n/, 1)[0] ?? "";
  if (!header.includes("\t") || header.includes(",")) return text;
  return text
    .split(/\r?\n/)
    .map((line) =>
      line
        .split("\t")
        .map((cell) => (/[",\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell))
        .join(","),
    )
    .join("\n");
}

/**
 * Putting a job-search spreadsheet onto the board.
 *
 * Two steps, always: a dry run that shows which column fed which field and
 * the first rows as they would land, then the real import. Changing a column
 * re-runs the dry run, so what you see is always what will be written. The
 * same import is `import_everything` with `text` over MCP; this is the
 * screen for checking a mapping, which is easier to do by eye.
 */
export function ImportSheetDialog({ trigger }: { trigger?: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [report, setReport] = useState<Report | null>(null);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [pending, startTransition] = useTransition();
  const fileRef = useRef<HTMLInputElement>(null);

  const reset = () => {
    setText("");
    setReport(null);
    setMapping({});
  };

  const check = (source: string, chosen: ColumnMapping) => {
    if (!source.trim()) return;
    startTransition(async () => {
      try {
        const result = await importSpreadsheetAction({ text: asCsv(source), mapping: chosen, dryRun: true });
        setReport(result);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not read that sheet.");
      }
    });
  };

  const pick = (field: ImportField, column: string) => {
    const next = { ...(report?.mapping ?? {}), ...mapping, [field]: column || NONE };
    // A column feeds one field; taking it here frees it elsewhere.
    for (const other of IMPORT_FIELDS) {
      if (other !== field && column && next[other] === column) next[other] = NONE;
    }
    setMapping(next);
    check(text, next);
  };

  const commit = () => {
    startTransition(async () => {
      try {
        const result = await importSpreadsheetAction({
          text: asCsv(text),
          mapping: { ...(report?.mapping ?? {}), ...mapping },
          dryRun: false,
        });
        const made = result.created.applications;
        const people = result.created.contacts;
        toast.success(
          made === 0
            ? "Nothing new to add. Everything in the sheet is already on the board."
            : `Added ${made} ${made === 1 ? "job" : "jobs"}${people ? ` and ${people} ${people === 1 ? "person" : "people"}` : ""}`,
        );
        setOpen(false);
        reset();
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "The import did not finish.");
      }
    });
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const content = await file.text();
    setText(content);
    setMapping({});
    check(content, {});
  };

  const blocking = report?.problems.find((problem) => problem.line === 1 && report.rows === 0);
  const ready = report && !blocking && report.created.applications > 0;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        {trigger ?? (
          <Button variant="outline" size="sm" className="shrink-0">
            <UploadIcon /> Import
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import a spreadsheet</DialogTitle>
          <DialogDescription>
            A Google Sheet or Excel file saved as CSV, or the export from Huntr or Teal. You see what
            would be added before anything is. Jobs already on the board are skipped.
          </DialogDescription>
        </DialogHeader>

        {!report ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <FileSpreadsheetIcon /> Choose a CSV file
              </Button>
              <span className="text-muted-foreground text-[13px]">or paste the cells below, header row included.</span>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv,.tsv,text/tab-separated-values"
                className="hidden"
                onChange={(event) => onFile(event.target.files?.[0])}
              />
            </div>
            <Label htmlFor="sheet-paste" className="sr-only">
              Paste the sheet
            </Label>
            <Textarea
              id="sheet-paste"
              rows={8}
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={"Company,Role,Status,Date applied\nNorthwind Trading,Operations Lead,Applied,2026-11-02"}
              className="font-mono text-[12px]"
            />
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-[13px]">
              This looks like {FORMAT_LABEL[report.format]} with {report.rows} {report.rows === 1 ? "row" : "rows"}.
              {report.dryRun ? " Check the columns, then import." : ""}
            </p>

            <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
              {IMPORT_FIELDS.map((field) => {
                const chosen = mapping[field] ?? report.mapping[field] ?? "";
                return (
                  <label key={field} className="flex items-center justify-between gap-3 text-[13px]">
                    <span className={cn(field === "company" || field === "roleTitle" ? "font-medium" : "text-muted-foreground")}>
                      {FIELD_LABEL[field]}
                    </span>
                    <select
                      className="border-input bg-background h-8 w-44 rounded-md border px-2 text-[13px]"
                      aria-label={FIELD_LABEL[field]}
                      value={chosen === NONE ? "" : chosen}
                      disabled={pending}
                      onChange={(event) => pick(field, event.target.value)}
                    >
                      <option value="">Not in this sheet</option>
                      {report.columns
                        .filter((column) => column.trim())
                        .map((column) => (
                          <option key={column} value={column}>
                            {column}
                          </option>
                        ))}
                    </select>
                  </label>
                );
              })}
            </div>

            {report.unused.length > 0 ? (
              <p className="text-muted-foreground text-[12.5px]">
                Not read: {report.unused.join(", ")}. Anything left over goes nowhere, so pick a field for a
                column you want kept.
              </p>
            ) : null}

            {report.preview.length > 0 ? (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-[12.5px]">
                  <thead className="text-muted-foreground text-left">
                    <tr className="border-b">
                      <th className="px-2 py-1.5 font-medium">Company</th>
                      <th className="px-2 py-1.5 font-medium">Role</th>
                      <th className="px-2 py-1.5 font-medium">Stage</th>
                      <th className="px-2 py-1.5 font-medium">Applied</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.preview.map((row) => (
                      <tr key={row.line} className="border-b last:border-0">
                        <td className="px-2 py-1.5">{row.company}</td>
                        <td className="px-2 py-1.5">{row.roleTitle}</td>
                        <td className="px-2 py-1.5">{STAGE_LABEL[row.stage as keyof typeof STAGE_LABEL] ?? row.stage}</td>
                        <td className="nums px-2 py-1.5">{row.appliedAt ?? ""}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}

            <ul className="space-y-1 text-[12.5px]">
              {report.created.applications > 0 ? (
                <li>
                  Adds {report.created.applications} {report.created.applications === 1 ? "job" : "jobs"}
                  {report.created.contacts > 0
                    ? ` and ${report.created.contacts} ${report.created.contacts === 1 ? "person" : "people"}`
                    : ""}
                  .
                </li>
              ) : null}
              {report.duplicates.length > 0 ? (
                <li className="text-muted-foreground">
                  Skips {report.duplicates.length} already on the board
                  {report.duplicates.length <= 3
                    ? `: ${report.duplicates.map((row) => `${row.company}, ${row.roleTitle}`).join("; ")}`
                    : ""}
                  .
                </li>
              ) : null}
              {report.problems.slice(0, 6).map((problem) => (
                <li key={`${problem.line}:${problem.problem}`} className="text-warning">
                  {problem.line > 1 ? `Row ${problem.line}: ` : ""}
                  {problem.problem.replace("Pass mapping to name it.", "Pick it above.")}
                </li>
              ))}
              {report.problems.length > 6 ? (
                <li className="text-muted-foreground">And {report.problems.length - 6} more like those.</li>
              ) : null}
            </ul>
          </div>
        )}

        <DialogFooter>
          {report ? (
            <Button variant="ghost" onClick={reset} disabled={pending}>
              Start over
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
          )}
          {report ? (
            <Button onClick={commit} disabled={pending || !ready}>
              {pending && <LoaderCircleIcon className="animate-spin" />}
              {ready
                ? `Import ${report.created.applications} ${report.created.applications === 1 ? "job" : "jobs"}`
                : "Nothing to import"}
            </Button>
          ) : (
            <Button onClick={() => check(text, {})} disabled={pending || !text.trim()}>
              {pending && <LoaderCircleIcon className="animate-spin" />}
              Check it
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
