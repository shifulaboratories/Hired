"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  BriefcaseIcon,
  CheckIcon,
  ClipboardPasteIcon,
  CornerDownLeftIcon,
  FileTextIcon,
  LinkIcon,
  LoaderCircleIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ACTIVITY_LABEL, STAGE_LABEL, STAGE_TONE } from "@/lib/stages";
import { isConfident, type QuickLogMatch, type QuickLogReading } from "@/lib/quick-log";
import { PASTE_LABEL, classifyPaste, pastedUrl, type PasteKind } from "@/lib/paste-kind";
import { stashPaste } from "@/lib/paste-handoff";
import { commitQuickLogAction, readQuickLogAction } from "@/server/actions";
import { appendWinAction, capturePastedLinkAction, currentRoleAction } from "@/server/actions-qol";
import type { ActivityType, Stage } from "@prisma/client";
import { cn } from "@/lib/utils";

/** What the button says for each kind of paste. */
const VERB: Record<PasteKind, string> = {
  link: "Track it",
  posting: "Start an application",
  resume: "Import it",
  brag: "Save the win",
  email: "Read it",
  log: "Read it",
};

/** What a paste can be filed as, if the guess was wrong. */
const ALTERNATIVES: PasteKind[] = ["log", "posting", "resume", "brag"];

/**
 * One box for whatever you have: a job link, a posting, a resume, a
 * recruiter's email, a win, or a line about what happened.
 *
 * It reads the paste (src/lib/paste-kind.ts, pinned in rules.test.mjs) and
 * says what it thinks it is before doing anything, with the other readings
 * one click away. Each kind goes to a data function an assistant reaches
 * too: a link to captureJobPosting (capture_job_posting), a posting or a
 * resume to the dialog that already files those, a win to
 * appendToRoleBackground (append_role_background), and an email or a line to
 * the quick log below, which matches it against the board.
 *
 * The quick log is still one line, one match, one write, and it always shows
 * its work: what it thinks you meant is on screen before anything is written,
 * because a wrong guess written silently is worse than no guess.
 */
export function QuickLog({ hasApplications = true }: { hasApplications?: boolean }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [override, setOverride] = useState<PasteKind | null>(null);
  const [reading, setReading] = useState<QuickLogReading | null>(null);
  const [chosen, setChosen] = useState<QuickLogMatch | null>(null);
  const [withStage, setWithStage] = useState(true);
  const [role, setRole] = useState<{ id: string; title: string; company: string } | null>(null);
  const [reading_, startReading] = useTransition();
  const [writing, startWriting] = useTransition();

  const guessed = text.trim() ? classifyPaste(text) : "log";
  const kind: PasteKind = override ?? guessed;
  const routesElsewhere = kind === "link" || kind === "posting" || kind === "resume" || kind === "brag";

  const reset = () => {
    setText("");
    setReading(null);
    setChosen(null);
    setOverride(null);
    setRole(null);
  };

  const read = () => {
    const line = text.trim();
    if (!line) return;
    startReading(async () => {
      try {
        const result = await readQuickLogAction(line);
        setReading(result);
        setChosen(isConfident(result.matches) ? result.matches[0] : null);
        setWithStage(true);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not read that.");
      }
    });
  };

  const route = () => {
    const body = text.trim();
    if (!body) return;
    if (kind === "link") {
      const url = pastedUrl(body) ?? body;
      startWriting(async () => {
        const result = await capturePastedLinkAction(url);
        if (result.ok) {
          toast.success(`${result.roleTitle} at ${result.company} is on your wishlist`, {
            action: { label: "Open", onClick: () => router.push(`/applications/${result.id}`) },
          });
          reset();
        } else if (result.duplicateId) {
          const id = result.duplicateId;
          toast.message("That job is already on the board.", {
            action: { label: "Open it", onClick: () => router.push(`/applications/${id}`) },
          });
          reset();
        } else {
          // The page would not say who or what. The form takes it from here.
          stashPaste("posting", { jobUrl: url });
          toast.message("The page didn't say the company and role. Fill those in and it's tracked.");
          router.push("/applications?new=1");
        }
      });
    } else if (kind === "posting") {
      stashPaste("posting", { jobDescription: body });
      router.push("/applications?new=1");
    } else if (kind === "resume") {
      stashPaste("resume", { text: body });
      router.push("/me?import=1");
    } else if (kind === "brag") {
      startWriting(async () => {
        const target = role ?? (await currentRoleAction());
        if (!target) {
          toast.message("Add the job you're in first, then wins have somewhere to go.", {
            action: { label: "Add a role", onClick: () => router.push("/me") },
          });
          return;
        }
        if (!role) {
          // First press shows where it will go; the second saves.
          setRole(target);
          return;
        }
        try {
          await appendWinAction(target.id, body);
          toast.success(`Saved to ${target.title}${target.company ? ` at ${target.company}` : ""}`);
          reset();
        } catch (error) {
          toast.error(error instanceof Error ? error.message : "Could not save that.");
        }
      });
    }
  };

  // Only offered when the words name a stage the application is not already in.
  const stageMove =
    reading?.stage && chosen && reading.stage !== chosen.stage ? (reading.stage as Stage) : null;

  const commit = () => {
    if (!chosen) return;
    startWriting(async () => {
      try {
        await commitQuickLogAction({
          applicationId: chosen.id,
          body: text.trim(),
          type: (reading?.type ?? "NOTE") as ActivityType,
          stage: stageMove && withStage ? stageMove : null,
        });
        toast.success(
          stageMove && withStage
            ? `Logged, and moved to ${STAGE_LABEL[stageMove]}`
            : `Logged against ${chosen.company}`,
        );
        reset();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not log that.");
      }
    });
  };

  const go = () => (routesElsewhere ? route() : reading && chosen ? commit() : read());
  const busy = reading_ || writing;
  const KindIcon =
    kind === "link" ? LinkIcon : kind === "posting" ? BriefcaseIcon : kind === "resume" ? FileTextIcon : kind === "brag" ? SparklesIcon : ClipboardPasteIcon;
  const multiline = text.includes("\n") || text.length > 120;

  return (
    <div className="bg-card shadow-card mt-4 rounded-xl p-3 first:mt-0">
      <div className={cn("flex gap-2", multiline ? "items-end" : "items-center")}>
        <Textarea
          value={text}
          rows={multiline ? 5 : 1}
          onChange={(event) => {
            setText(event.target.value);
            if (reading) setReading(null);
            if (role) setRole(null);
          }}
          onKeyDown={(event) => {
            // Enter files it; Shift+Enter is a new line, for pasting an email.
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              go();
            }
            if (event.key === "Escape") reset();
          }}
          placeholder={
            hasApplications
              ? "Paste anything: a job link, a posting, a recruiter's email, your resume, or a win"
              : "Paste a job link or your resume to get going"
          }
          aria-label="Paste a link, a posting, an email, a resume or a win"
          className="max-h-60 min-h-9 resize-none border-0 bg-transparent px-1 py-2 shadow-none focus-visible:ring-0 inline-edit"
        />
        <Button
          variant={(reading && chosen) || routesElsewhere ? "default" : "outline"}
          size="sm"
          disabled={!text.trim() || busy}
          onClick={go}
          className="shrink-0"
        >
          {busy ? (
            <LoaderCircleIcon className="animate-spin" />
          ) : reading && chosen ? (
            <CheckIcon />
          ) : routesElsewhere ? (
            <KindIcon />
          ) : (
            <CornerDownLeftIcon />
          )}
          {reading && chosen ? "Log it" : kind === "brag" && role ? "Save it" : VERB[kind]}
        </Button>
      </div>

      {text.trim() && !reading && (
        <div className="text-faint mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 border-t pt-1.5 text-[11.5px]">
          <span className="flex items-center gap-1">
            <KindIcon className="size-3" />
            {kind === "brag" && role
              ? `Goes under ${role.title}${role.company ? ` at ${role.company}` : ""}, in this month's section`
              : `Looks like ${PASTE_LABEL[kind].toLowerCase()}`}
          </span>
          {kind !== "link" && (
            <span className="flex flex-wrap items-center gap-1">
              <span>· file it as</span>
              {ALTERNATIVES.filter((alt) => alt !== kind && !(kind === "email" && alt === "log")).map((alt) => (
                <button
                  key={alt}
                  type="button"
                  onClick={() => {
                    setOverride(alt);
                    setRole(null);
                  }}
                  className="hover:text-foreground underline decoration-dotted underline-offset-2"
                >
                  {alt === "log" ? "an update" : alt === "posting" ? "a posting" : alt === "resume" ? "a resume" : "a win"}
                </button>
              ))}
            </span>
          )}
          <button type="button" onClick={reset} className="hover:text-foreground ml-auto flex items-center gap-1">
            <XIcon className="size-3" /> Clear
          </button>
        </div>
      )}

      {reading && (
        <div className="mt-2.5 border-t pt-2.5">
          {reading.matches.length === 0 ? (
            <p className="text-muted-foreground text-[12.5px]">
              Nothing on your board matches that. Name the company in the line — &ldquo;spoke
              to Stripe today&rdquo; — or open the application and log it there.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-faint text-[11.5px]">
                  {chosen ? "Logging against" : "Which one?"}
                </span>
                {reading.matches.map((match) => (
                  <button
                    key={match.id}
                    type="button"
                    onClick={() => setChosen(chosen?.id === match.id ? null : match)}
                    className={cn(
                      "rounded-chip flex items-center gap-1.5 px-2 py-1 text-[12px] transition-colors",
                      chosen?.id === match.id
                        ? "bg-accent text-foreground font-medium"
                        : "text-muted-foreground hover:bg-accent/60",
                    )}
                  >
                    <span
                      className="size-1.5 shrink-0 rounded-full"
                      style={{ background: STAGE_TONE[match.stage as Stage] }}
                    />
                    {match.company}
                    <span className="text-faint">{match.roleTitle}</span>
                  </button>
                ))}
              </div>

              <div className="text-faint mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px]">
                <span>Filed as {ACTIVITY_LABEL[(reading.type ?? "NOTE") as ActivityType]}</span>
                {stageMove && (
                  <label className="flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={withStage}
                      onChange={(event) => setWithStage(event.target.checked)}
                      className="accent-[var(--primary)]"
                    />
                    Also move to {STAGE_LABEL[stageMove]}
                  </label>
                )}
                <button
                  type="button"
                  onClick={reset}
                  className="hover:text-foreground ml-auto flex items-center gap-1"
                >
                  <XIcon className="size-3" /> Clear
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
