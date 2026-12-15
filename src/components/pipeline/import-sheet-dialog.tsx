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
import { STAGE_KEY } from "@/lib/stages";
import { useT } from "@/components/locale";
import type { MessageKey } from "@/lib/i18n";
import { importSpreadsheetAction } from "@/server/actions-mcp";
import { cn } from "@/lib/utils";

type Report = Awaited<ReturnType<typeof importSpreadsheetAction>>;

const FIELD_LABEL = {
  company: "board.col.company",
  roleTitle: "board.new.role",
  stage: "board.col.stage",
  jobUrl: "board.import.field.jobUrl",
  location: "board.col.location",
  workMode: "board.import.field.workMode",
  salaryRange: "board.col.salary",
  appliedAt: "board.import.field.appliedAt",
  notes: "board.import.field.notes",
  jobDescription: "board.new.jobDescription",
  contactName: "board.import.field.contactName",
  contactEmail: "board.import.field.contactEmail",
} as const satisfies Record<ImportField, MessageKey>;

const FORMAT_LABEL = {
  csv: "board.import.format.csv",
  huntr: "board.import.format.huntr",
  teal: "board.import.format.teal",
} as const satisfies Record<Report["format"], MessageKey>;

const isStage = (value: string): value is keyof typeof STAGE_KEY => value in STAGE_KEY;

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
  const t = useT();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  /** "3 jobs", "3 jobs and 2 people": the counts as one phrase, for whichever sentence holds them. */
  const jobsAndPeople = (jobs: number, people: number) =>
    people > 0
      ? t("board.import.jobsAndPeople", { jobs: t.n("board.import.jobs", jobs), people: t.n("board.import.people", people) })
      : t.n("board.import.jobs", jobs);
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
        toast.error(error instanceof Error ? error.message : t("board.import.readFailed"));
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
            ? t("board.import.nothingNew")
            : t("board.import.added", { what: jobsAndPeople(made, people) }),
        );
        setOpen(false);
        reset();
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("board.import.failed"));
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
            <UploadIcon /> {t("board.import.button")}
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("board.import.title")}</DialogTitle>
          <DialogDescription>{t("board.import.description")}</DialogDescription>
        </DialogHeader>

        {!report ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                <FileSpreadsheetIcon /> {t("board.import.choose")}
              </Button>
              <span className="text-muted-foreground text-[13px]">{t("board.import.orPaste")}</span>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv,.tsv,text/tab-separated-values"
                className="hidden"
                onChange={(event) => onFile(event.target.files?.[0])}
              />
            </div>
            <Label htmlFor="sheet-paste" className="sr-only">
              {t("board.import.pasteLabel")}
            </Label>
            <Textarea
              id="sheet-paste"
              rows={8}
              value={text}
              onChange={(event) => setText(event.target.value)}
              // An example of the input format, left in English: the column guesser reads English headers.
              placeholder={"Company,Role,Status,Date applied\nNorthwind Trading,Operations Lead,Applied,2026-11-02"}
              className="font-mono text-[12px]"
            />
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-[13px]">
              {t("board.import.looksLike", { format: t(FORMAT_LABEL[report.format]), rows: t.n("board.import.rows", report.rows) })}
              {report.dryRun ? ` ${t("board.import.checkColumns")}` : ""}
            </p>

            <div className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
              {IMPORT_FIELDS.map((field) => {
                const chosen = mapping[field] ?? report.mapping[field] ?? "";
                return (
                  <label key={field} className="flex items-center justify-between gap-3 text-[13px]">
                    <span className={cn(field === "company" || field === "roleTitle" ? "font-medium" : "text-muted-foreground")}>
                      {t(FIELD_LABEL[field])}
                    </span>
                    <select
                      className="border-input bg-background h-8 w-44 rounded-md border px-2 text-[13px]"
                      aria-label={t(FIELD_LABEL[field])}
                      value={chosen === NONE ? "" : chosen}
                      disabled={pending}
                      onChange={(event) => pick(field, event.target.value)}
                    >
                      <option value="">{t("board.import.notInSheet")}</option>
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
                {t("board.import.unused", { columns: report.unused.join(", ") })}
              </p>
            ) : null}

            {report.preview.length > 0 ? (
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-[12.5px]">
                  <thead className="text-muted-foreground text-left">
                    <tr className="border-b">
                      <th className="px-2 py-1.5 font-medium">{t("board.col.company")}</th>
                      <th className="px-2 py-1.5 font-medium">{t("board.new.role")}</th>
                      <th className="px-2 py-1.5 font-medium">{t("board.col.stage")}</th>
                      <th className="px-2 py-1.5 font-medium">{t("board.import.applied")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.preview.map((row) => (
                      <tr key={row.line} className="border-b last:border-0">
                        <td className="px-2 py-1.5">{row.company}</td>
                        <td className="px-2 py-1.5">{row.roleTitle}</td>
                        <td className="px-2 py-1.5">{isStage(row.stage) ? t(STAGE_KEY[row.stage]) : row.stage}</td>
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
                  {t("board.import.adds", { what: jobsAndPeople(report.created.applications, report.created.contacts) })}
                </li>
              ) : null}
              {report.duplicates.length > 0 ? (
                <li className="text-muted-foreground">
                  {report.duplicates.length <= 3
                    ? t.n("board.import.skipsNamed", report.duplicates.length, {
                        names: report.duplicates.map((row) => `${row.company}, ${row.roleTitle}`).join("; "),
                      })
                    : t.n("board.import.skips", report.duplicates.length)}
                </li>
              ) : null}
              {report.problems.slice(0, 6).map((problem) => (
                <li key={`${problem.line}:${problem.problem}`} className="text-warning">
                  {problem.line > 1 ? t("board.import.rowPrefix", { line: problem.line }) : ""}
                  {problem.problem.replace("Pass mapping to name it.", t("board.import.pickAbove"))}
                </li>
              ))}
              {report.problems.length > 6 ? (
                <li className="text-muted-foreground">{t("board.import.moreProblems", { count: report.problems.length - 6 })}</li>
              ) : null}
            </ul>
          </div>
        )}

        <DialogFooter>
          {report ? (
            <Button variant="ghost" onClick={reset} disabled={pending}>
              {t("board.import.startOver")}
            </Button>
          ) : (
            <Button variant="ghost" onClick={() => setOpen(false)}>
              {t("common.cancel")}
            </Button>
          )}
          {report ? (
            <Button onClick={commit} disabled={pending || !ready}>
              {pending && <LoaderCircleIcon className="animate-spin" />}
              {ready
                ? t("board.import.importN", { what: t.n("board.import.jobs", report.created.applications) })
                : t("board.import.nothing")}
            </Button>
          ) : (
            <Button onClick={() => check(text, {})} disabled={pending || !text.trim()}>
              {pending && <LoaderCircleIcon className="animate-spin" />}
              {t("board.import.check")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
