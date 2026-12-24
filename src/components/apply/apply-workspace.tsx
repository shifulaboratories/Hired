"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeftIcon,
  CheckCircle2Icon,
  CircleIcon,
  CopyIcon,
  ExternalLinkIcon,
  FileTextIcon,
  MailIcon,
  PencilIcon,
  SendIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { PaperThumb } from "@/components/resume/paper-thumb";
import { ResumePaper, type PaperSettings } from "@/components/resume/resume-paper";
import { Markdown } from "@/components/markdown";
import { moveStageAction, updateApplicationAction } from "@/server/actions";
import type { ApplyChecklist } from "@/lib/data/apply";
import { INTL_TAG, type MessageKey, type Translate } from "@/lib/i18n";
import { useT } from "@/components/locale";
import type { ResumeDoc } from "@/lib/resume-schema";
import { cn } from "@/lib/utils";
import { copyText } from "@/lib/copy-text";

type Pane = "resume" | "letter";

type Item = ApplyChecklist["items"][number];

const CHECK_LABEL = {
  posting: "apply.checkPosting",
  resume: "apply.checkResume",
  tailored: "apply.checkTailored",
  letter: "apply.checkLetter",
  live: "apply.checkLive",
  person: "apply.checkPerson",
} as const satisfies Record<Item["key"], MessageKey>;

/**
 * The checklist's detail line in the reader's language. Whether an item is
 * done is still decided once, in src/lib/data/apply.ts, which also writes the
 * English the tools read; this only re-says that verdict, and falls back to
 * the data layer's own line where it cannot.
 */
function checkDetail(
  item: Item,
  checklist: ApplyChecklist,
  jobUrl: string,
  t: Translate,
): string {
  switch (item.key) {
    case "posting":
      return t(item.done ? "apply.checkPostingDone" : "apply.checkPostingTodo");
    case "resume":
      return checklist.resume
        ? t("apply.checkResumeDone", { name: checklist.resume.name })
        : t("apply.checkResumeTodo");
    case "tailored":
      return t(item.done ? "apply.checkTailoredDone" : "apply.checkTailoredTodo");
    case "letter": {
      if (!item.done) return t("apply.checkLetterTodo");
      const cover = checklist.letters.find((letter) => letter.kind === "COVER_LETTER");
      return t("apply.checkLetterDone", { title: cover?.title || t("apply.checkLetter") });
    }
    case "live":
      if (item.done) return t("apply.checkLiveDone");
      return t(jobUrl ? "apply.checkLiveGone" : "apply.checkLiveNoLink");
    case "person": {
      if (!item.done) return t("apply.checkPersonTodo");
      const count = Number.parseInt(item.detail, 10);
      return Number.isFinite(count) ? t.n("apply.checkPersonDone", count) : item.detail;
    }
    default:
      return item.detail;
  }
}

/**
 * The apply-mode screen. Posting left, document right, answers and checklist
 * below; on a phone they stack in that order, because that is the order you
 * read them in. See the page for why it exists.
 */
export function ApplyWorkspace({
  application,
  checklist,
  resumes,
  resume,
  letters,
  answers,
}: {
  application: {
    id: string;
    roleTitle: string;
    company: string;
    stage: string;
    jobUrl: string;
    jobDescription: string;
    location: string;
    salaryRange: string;
    appliedAt: string | null;
  };
  checklist: ApplyChecklist;
  resumes: { id: string; name: string }[];
  resume: { id: string; name: string; doc: ResumeDoc; settings: PaperSettings } | null;
  letters: { id: string; title: string; kind: string; body: string }[];
  /** The answers bank, rendered on the server. */
  answers: React.ReactNode;
}) {
  const t = useT();
  const router = useRouter();
  const [pane, setPane] = useState<Pane>("resume");
  const [pending, start] = useTransition();
  const applied = application.stage !== "WISHLIST";
  const missing = checklist.items.filter((item) => item.required && !item.done);

  const pickResume = (resumeId: string) =>
    start(async () => {
      try {
        await updateApplicationAction(application.id, { resumeId });
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("apply.couldNotPick"));
      }
    });

  const sent = () =>
    start(async () => {
      try {
        await moveStageAction(application.id, "APPLIED");
        toast.success(t("apply.appliedTo", { company: application.company }), {
          description: t("apply.appliedDescription"),
        });
        router.push(`/applications/${application.id}`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("apply.couldNotMove"));
      }
    });

  const copyLetter = async (text: string) => {
    try {
      await copyText(text);
      toast.success(t("apply.letterCopied"));
    } catch {
      toast.error(t("apply.noClipboard"));
    }
  };

  return (
    <div className="flex min-h-[calc(100svh-4rem)] flex-col">
      {/* The bar: where you are, and the one move this screen ends in. */}
      <div className="bg-background/95 sticky top-16 z-10 flex flex-wrap items-center gap-3 border-b px-4 py-3 backdrop-blur md:px-7">
        <Button asChild variant="ghost" size="icon-sm" aria-label={t("apply.back")}>
          <Link href={`/applications/${application.id}`}>
            <ArrowLeftIcon />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <div className="text-muted-foreground text-[11px] font-semibold tracking-[0.14em] uppercase">
            {t("apply.mode")}
          </div>
          <h1 className="truncate text-[16px] font-semibold tracking-tight">
            {application.roleTitle} <span className="text-muted-foreground font-normal">{t("apply.atCompany", { company: application.company })}</span>
          </h1>
        </div>
        {application.jobUrl && (
          <Button asChild variant="outline" size="sm">
            <a href={application.jobUrl} target="_blank" rel="noreferrer">
              {t("apply.openForm")} <ExternalLinkIcon />
            </a>
          </Button>
        )}
        {applied ? (
          <Badge variant="success">
            {application.appliedAt
              ? t("apply.appliedOn", {
                  date: new Date(application.appliedAt).toLocaleDateString(INTL_TAG[t.locale]),
                })
              : t("apply.applied")}
          </Badge>
        ) : (
          <Button size="sm" onClick={sent} disabled={pending}>
            <SendIcon /> {t("apply.sentIt")}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 flex-1 gap-0 lg:grid-cols-2">
        {/* The posting */}
        <section className="min-w-0 border-b px-4 py-5 md:px-7 lg:max-h-[calc(100svh-8.5rem)] lg:overflow-y-auto lg:border-r lg:border-b-0">
          <div className="text-muted-foreground mb-2 flex flex-wrap gap-x-3 text-[12px]">
            {application.location && <span>{application.location}</span>}
            {application.salaryRange && <span>{application.salaryRange}</span>}
          </div>
          {application.jobDescription.trim() ? (
            <div className="prose-sm text-[13.5px] leading-relaxed">
              <Markdown text={application.jobDescription} />
            </div>
          ) : (
            <p className="text-muted-foreground text-[13px]">
              {t("apply.noPosting")}
            </p>
          )}
        </section>

        {/* What you are sending */}
        <section className="min-w-0 px-4 py-5 md:px-7 lg:max-h-[calc(100svh-8.5rem)] lg:overflow-y-auto">
          <div className="mb-3 flex items-center gap-1">
            {(["resume", "letter"] as const).map((key) => (
              <Button
                key={key}
                size="sm"
                variant={pane === key ? "secondary" : "ghost"}
                onClick={() => setPane(key)}
                aria-pressed={pane === key}
              >
                {key === "resume" ? <FileTextIcon /> : <MailIcon />}
                {key === "resume"
                  ? t("apply.resume")
                  : letters.length
                    ? t("apply.letterCount", { count: letters.length })
                    : t("apply.letter")}
              </Button>
            ))}
          </div>

          {pane === "resume" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Select value={resume?.id ?? ""} onValueChange={pickResume}>
                  <SelectTrigger size="sm" className="w-64" aria-label={t("apply.resumeToSend")}>
                    <SelectValue placeholder={t("apply.pickResume")} />
                  </SelectTrigger>
                  <SelectContent>
                    {resumes.map((row) => (
                      <SelectItem key={row.id} value={row.id}>
                        {row.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {resume && (
                  <>
                    <Button asChild variant="ghost" size="sm">
                      <Link href={`/resumes/${resume.id}`}>
                        <PencilIcon /> {t("common.edit")}
                      </Link>
                    </Button>
                    <Button asChild variant="ghost" size="sm">
                      <a href={`/api/resumes/${resume.id}/pdf`}>PDF</a>
                    </Button>
                  </>
                )}
              </div>
              {resume ? (
                <PaperThumb className="aspect-[8.5/11] rounded-lg border shadow-sm">
                  <ResumePaper doc={resume.doc} settings={resume.settings} />
                </PaperThumb>
              ) : (
                <p className="text-muted-foreground text-[13px]">
                  {t("apply.noResume")}
                </p>
              )}
            </div>
          )}

          {pane === "letter" && (
            <div className="space-y-4">
              {letters.length === 0 ? (
                <p className="text-muted-foreground text-[13px]">
                  {t("apply.noLetter")}
                </p>
              ) : (
                letters.map((letter) => (
                  <article key={letter.id} className="rounded-lg border">
                    <header className="flex items-center gap-2 border-b px-3 py-2">
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
                        {letter.title || t("apply.letter")}
                      </span>
                      <Button variant="ghost" size="xs" onClick={() => copyLetter(letter.body)}>
                        <CopyIcon className="size-3" /> {t("common.copy")}
                      </Button>
                    </header>
                    <div className="max-h-[50svh] overflow-y-auto px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap">
                      {letter.body}
                    </div>
                  </article>
                ))
              )}
              <Button asChild variant="ghost" size="sm">
                <Link href="/me?tab=letters">{t("apply.allLetters")}</Link>
              </Button>
            </div>
          )}
        </section>
      </div>

      <div className="grid grid-cols-1 gap-0 border-t lg:grid-cols-[minmax(0,1fr)_22rem]">
        <section className="px-4 py-5 md:px-7">
          <h2 className="mb-3 text-[14px] font-semibold">{t("apply.answers")}</h2>
          {answers}
        </section>

        <section className="border-t px-4 py-5 md:px-7 lg:border-t-0 lg:border-l">
          <h2 className="mb-3 flex items-center justify-between text-[14px] font-semibold">
            {t("apply.beforeYouSend")}
            {checklist.ready ? (
              <Badge variant="success">{t("apply.ready")}</Badge>
            ) : (
              <Badge variant="warning">{t.n("apply.missing", missing.length)}</Badge>
            )}
          </h2>
          <ul className="space-y-2.5">
            {checklist.items.map((item) => (
              <li key={item.key} className="flex gap-2.5">
                {item.done ? (
                  <CheckCircle2Icon className="mt-0.5 size-4 shrink-0 text-[var(--success)]" />
                ) : (
                  <CircleIcon
                    className={cn(
                      "mt-0.5 size-4 shrink-0",
                      item.required ? "text-[var(--warning)]" : "text-faint",
                    )}
                  />
                )}
                <div className="min-w-0">
                  <div className={cn("text-[13px] font-medium", item.done && "text-muted-foreground")}>
                    {t(CHECK_LABEL[item.key])}
                    {item.required && !item.done && (
                      <span className="text-[var(--warning)]"> · {t("apply.needed")}</span>
                    )}
                  </div>
                  <div className="text-muted-foreground text-[12px] leading-snug">
                    {checkDetail(item, checklist, application.jobUrl, t)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          {!applied && (
            <Button className="mt-4 w-full" onClick={sent} disabled={pending}>
              <SendIcon /> {t("apply.sentMove")}
            </Button>
          )}
          <p className="text-muted-foreground mt-2 text-[11.5px]">
            {t("apply.moveHint")}
          </p>
        </section>
      </div>
    </div>
  );
}
