"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import {
  ArrowRightIcon,
  BriefcaseIcon,
  CircleHelpIcon,
  DownloadIcon,
  LockIcon,
  MapPinIcon,
  MessageSquareWarningIcon,
  PlusIcon,
  SparklesIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/page-header";
import { Lift, Stagger, StaggerItem } from "@/components/motion";
import { useAsk } from "@/components/assistant/ask";
import { cn, dateRange, truncate } from "@/lib/utils";
import { GROUP_ORDER, roleGroup } from "@/lib/role-groups";
import { resolveOpenQuestionAction } from "@/server/actions";
import type { RoleTimeline } from "@/lib/resume-lint";
import type { RoleCompleteness } from "@/lib/role-health";
import { useT } from "@/components/locale";
import { INTL_TAG, type MessageKey, type Translate } from "@/lib/i18n";
import type { RoleGroup } from "@/lib/role-groups";

type RoleCard = {
  id: string;
  company: string;
  title: string;
  location: string;
  employmentType: string;
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  summary: string;
  tags: string[];
  backgroundLength: number;
  highlightCount: number;
  /** An evidence-only preview, for a role with no scope summary. */
  excerpt: string;
  rules: number;
  caveats: number;
  open: number;
  /** Days since anything was written into the background. */
  daysSinceAdded: number;
  /** How much material there is to write from, and the next thing to add. */
  completeness: RoleCompleteness;
};

type OpenQuestion = {
  roleId: string | null;
  role: string;
  question: string;
  kind: "background" | "start_date" | "end_date";
};

/** The screen's wording of GROUP_LABEL in lib/role-groups. */
const GROUP_KEY = {
  employment: "me.roles.groupEmployment",
  contract: "me.roles.groupContract",
  advisory: "me.roles.groupAdvisory",
  internship: "me.roles.groupInternship",
} as const satisfies Record<RoleGroup, MessageKey>;

/** A current job with nothing added for this long gets a nudge on its card. */
const STALE_DAYS = 30;

export function RolesPanel({
  roles,
  openQuestions,
  timeline,
}: {
  roles: RoleCard[];
  openQuestions: OpenQuestion[];
  timeline: RoleTimeline;
}) {
  const t = useT();
  if (roles.length === 0) {
    return (
      <EmptyState
        icon={BriefcaseIcon}
        title={t("me.roles.emptyTitle")}
        say={[t("me.roles.say1"), t("me.roles.say2"), t("me.roles.say3")]}
        description={t("me.roles.emptyBody")}
        action={
          // Links rather than the dialogs themselves: both are already mounted
          // by the page above and open on a URL parameter, which is what the
          // setup strip links to as well. One button that works two ways beats
          // a second copy of a dialog.
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link href="/me?import=1">
                <DownloadIcon /> {t("me.roles.pasteResume")}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/me?new=role">
                <PlusIcon /> {t("me.roles.addByHand")}
              </Link>
            </Button>
          </div>
        }
      />
    );
  }

  // Grouped by kind of role when there is more than one kind: three advisory
  // seats listed between two jobs read as job-hopping; under their own
  // heading they read as what they are.
  const groups = GROUP_ORDER.map((group) => ({
    group,
    roles: roles.filter((role) => roleGroup(role.employmentType) === group),
  })).filter((entry) => entry.roles.length > 0);

  return (
    <div className="space-y-6">
      {openQuestions.length > 0 && <OpenQuestions questions={openQuestions} />}
      <Timeline timeline={timeline} />
      {groups.map(({ group, roles: members }) => (
        <section key={group} className="space-y-3">
          {groups.length > 1 && (
            <h2 className="text-muted-foreground text-[12px] font-medium tracking-wide uppercase">
              {t(GROUP_KEY[group])}
              <span className="ml-1.5 tabular-nums">{members.length}</span>
            </h2>
          )}
          <RoleGrid roles={members} />
        </section>
      ))}
    </div>
  );
}

function RoleGrid({ roles }: { roles: RoleCard[] }) {
  const t = useT();
  const ask = useAsk();
  return (
    <Stagger className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
      {roles.map((role) => {
        const stale = role.isCurrent && role.daysSinceAdded >= STALE_DAYS;
        return (
          <StaggerItem key={role.id}>
            <Lift>
              <Link href={`/me/${role.id}`} className="block h-full">
                <Card className="group hover:shadow-raised relative h-full overflow-hidden transition-shadow duration-200 ease-[var(--ease-settle)]">
                  <CardContent className="relative flex h-full flex-col pt-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-semibold tracking-tight">{role.title}</div>
                        <div className="text-muted-foreground truncate text-sm font-medium">{role.company}</div>
                      </div>
                      {role.isCurrent && (
                        <Badge variant="success" className="shrink-0">
                          {t("me.roles.current")}
                        </Badge>
                      )}
                    </div>

                    <div className="text-muted-foreground mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      <span>{dateRange(role.startDate, role.endDate, role.isCurrent, t)}</span>
                      {role.location && (
                        <span className="flex items-center gap-1">
                          <MapPinIcon className="size-3" />
                          {role.location}
                        </span>
                      )}
                    </div>

                    {(role.summary || role.excerpt) && (
                      <p className="text-muted-foreground mt-3 line-clamp-2 text-sm leading-relaxed">
                        {truncate(role.summary || role.excerpt, 130)}
                      </p>
                    )}

                    {role.tags.length > 0 && (
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        {role.tags.slice(0, 4).map((tag) => (
                          <Badge key={tag} variant="secondary" className="text-[10px]">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    )}

                    {stale && (
                      // The job you are in is the one whose details are
                      // freshest now and gone by the time a resume is due.
                      <div className="bg-warning-tint mt-3 flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-xs">
                        <span>{t("me.roles.stale", { weeks: Math.floor(role.daysSinceAdded / 7) })}</span>
                        <button
                          type="button"
                          onClick={(event) => {
                            event.preventDefault();
                            ask(
                              `Help me log what I've done lately in my ${role.title} role at ${role.company} (role id ${role.id}). Ask me what I worked on, shipped and learned since I last added to it, then file my answers with append_role_background. Don't invent anything I didn't say.`,
                            );
                          }}
                          className="text-primary shrink-0 font-medium hover:underline"
                        >
                          {t("me.roles.logRecent")}
                        </button>
                      </div>
                    )}

                    <Completeness value={role.completeness} />

                    <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-4 text-xs">
                      <span className="flex items-center gap-1.5">
                        <SparklesIcon className="text-muted-foreground size-3" />
                        <span className="font-medium tabular-nums">{role.highlightCount}</span>
                        <span className="text-muted-foreground">
                          {t.n("me.roles.highlightWord", role.highlightCount)}
                        </span>
                      </span>
                      <span className="text-muted-foreground tabular-nums">
                        {formatBackground(role.backgroundLength, t)}
                      </span>
                      {/* What the background carries besides evidence, so a rule
                          or an unsettled fact shows from the list rather than
                          only once you open the role. */}
                      <Marks role={role} />
                      <ArrowRightIcon className="text-muted-foreground ml-auto size-3.5 transition-transform group-hover:translate-x-0.5" />
                    </div>
                  </CardContent>
                </Card>
              </Link>
            </Lift>
          </StaggerItem>
        );
      })}
    </Stagger>
  );
}

function Marks({ role }: { role: RoleCard }) {
  const t = useT();
  const marks = [
    { count: role.rules, icon: LockIcon, key: "rules", className: "text-muted-foreground" },
    { count: role.caveats, icon: MessageSquareWarningIcon, key: "caveats", className: "text-muted-foreground" },
    { count: role.open, icon: CircleHelpIcon, key: "open", className: "text-warning" },
  ].filter((mark) => mark.count > 0);
  if (marks.length === 0) return null;
  const title: Record<string, (n: number) => string> = {
    rules: (n) => t.n("me.roles.rulesTitle", n),
    caveats: (n) => t.n("me.roles.caveatsTitle", n),
    open: (n) => t("me.roles.openTitle", { count: n }),
  };
  return (
    <span className="flex items-center gap-2.5">
      {marks.map(({ count, icon: Icon, key, className }) => (
        <span
          key={key}
          title={title[key](count)}
          className={cn("flex items-center gap-1 tabular-nums", className)}
        >
          <Icon className="size-3" />
          {key === "open" ? t("me.roles.openCount", { count }) : count}
        </span>
      ))}
    </span>
  );
}

/**
 * What they have marked as not settled, across every role and the profile,
 * with the answer box right there. Answering puts the fact in as evidence
 * where the doubt was; a date is confirmed or corrected; "Drop" is for a
 * question that no longer matters. resolve_open_question is the same write.
 */
function OpenQuestions({ questions }: { questions: OpenQuestion[] }) {
  const t = useT();
  const [shownAll, setShownAll] = useState(false);
  const shown = shownAll ? questions : questions.slice(0, 6);
  return (
    <Card className="border-warning/40 border-dashed">
      <CardContent className="space-y-3 pt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <div className="flex items-center gap-2">
            <CircleHelpIcon className="text-warning size-4" />
            <h2 className="text-[15px] font-semibold tracking-tight">
              {questions.length === 1 ? t("me.open.titleOne") : t("me.open.titleMany", { count: questions.length })}
            </h2>
          </div>
          <p className="text-muted-foreground text-xs">
            {t("me.open.body")}
          </p>
        </div>
        <ul className="divide-border divide-y">
          {shown.map((item) => (
            <QuestionRow key={`${item.roleId}:${item.question}`} item={item} />
          ))}
        </ul>
        {questions.length > 6 && (
          <button
            type="button"
            onClick={() => setShownAll((value) => !value)}
            className="text-muted-foreground hover:text-foreground text-xs"
          >
            {shownAll ? t("me.open.showFewer") : t("me.open.showAll", { count: questions.length })}
          </button>
        )}
      </CardContent>
    </Card>
  );
}

function QuestionRow({ item }: { item: OpenQuestion }) {
  const t = useT();
  const [answering, setAnswering] = useState(false);
  const [answer, setAnswer] = useState("");
  const [pending, startTransition] = useTransition();
  const [gone, setGone] = useState(false);
  const isDate = item.kind !== "background";

  const settle = (reply?: string) =>
    startTransition(async () => {
      try {
        await resolveOpenQuestionAction(item.roleId, item.question, reply);
        setGone(true);
        toast.success(isDate ? t("me.open.dateConfirmed") : reply ? t("me.open.answered") : t("me.open.dropped"));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("me.couldNotSave"));
      }
    });

  if (gone) return null;
  return (
    <li className="py-2">
      <div className="flex flex-col gap-0.5 sm:flex-row sm:items-start sm:gap-3">
        {item.roleId ? (
          <Link
            href={`/me/${item.roleId}`}
            className="text-muted-foreground hover:text-foreground shrink-0 truncate pt-px text-xs sm:w-44"
          >
            {item.role}
          </Link>
        ) : (
          <Link
            href="/me?tab=profile"
            className="text-muted-foreground hover:text-foreground shrink-0 truncate pt-px text-xs sm:w-44"
          >
            {t("me.tab.profile")}
          </Link>
        )}
        <span className="min-w-0 flex-1 text-sm leading-snug">{truncate(item.question, 200)}</span>
        {!answering && (
          <span className="flex shrink-0 gap-1">
            {isDate ? (
              <>
                <Button variant="outline" size="sm" className="h-7 text-xs" disabled={pending} onClick={() => settle()}>
                  {t("me.open.right")}
                </Button>
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setAnswering(true)}>
                  {t("me.open.correct")}
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setAnswering(true)}>
                  {t("me.open.answer")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-muted-foreground h-7 text-xs"
                  disabled={pending}
                  onClick={() => settle()}
                  title={t("me.open.dropHint")}
                >
                  {t("me.open.drop")}
                </Button>
              </>
            )}
          </span>
        )}
      </div>
      {answering && (
        <form
          className="mt-2 flex gap-2 sm:pl-47"
          onSubmit={(event) => {
            event.preventDefault();
            if (answer.trim()) settle(answer.trim());
          }}
        >
          <Input
            autoFocus
            type={isDate ? "month" : "text"}
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
            placeholder={isDate ? "" : t("me.open.placeholder")}
            aria-label={t("me.open.answer")}
            className="h-9 md:h-8"
          />
          <Button type="submit" size="sm" disabled={pending || !answer.trim()}>
            {t("common.save")}
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setAnswering(false)}>
            {t("common.cancel")}
          </Button>
        </form>
      )}
    </li>
  );
}

function formatBackground(length: number, t: Translate) {
  if (length === 0) return t("me.roles.nothingWritten");
  const words = Math.round(length / 5.5);
  if (words < 1000) return t("me.roles.words", { count: words });
  const thousands = new Intl.NumberFormat(INTL_TAG[t.locale], {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(words / 1000);
  return t("me.roles.kWords", { count: thousands });
}

/**
 * How much there is to write from, as a thin bar, and the next thing to add
 * once it is under three quarters. The sentence is always something only the
 * person knows; the score is src/lib/role-health.ts.
 */
function Completeness({ value }: { value: RoleCompleteness }) {
  const t = useT();
  const tone =
    value.score >= 75 ? "bg-[var(--success)]" : value.score >= 40 ? "bg-primary" : "bg-[var(--warning)]";
  return (
    <div className="mt-4 space-y-1" title={value.next || t("me.roles.plenty")}>
      <div className="flex items-center gap-2">
        <div
          className="bg-muted h-1.5 flex-1 overflow-hidden rounded-full"
          role="meter"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={value.score}
          aria-label={t("me.roles.material")}
        >
          <div className={cn("h-full rounded-full", tone)} style={{ width: `${value.score}%` }} />
        </div>
        <span className="text-muted-foreground w-9 text-right text-[11px] tabular-nums">{value.score}%</span>
      </div>
      {value.score < 75 && value.next && <p className="text-faint text-[11.5px] leading-snug">{value.next}</p>}
    </div>
  );
}

/** A month index (year * 12 + month) as "Mar 2021", in the reader's language. */
function monthLabel(index: number, t: Translate) {
  const year = Math.floor((index - 1) / 12);
  return new Date(Date.UTC(year, index - year * 12 - 1, 1)).toLocaleDateString(INTL_TAG[t.locale], {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

/**
 * Every dated role on one line, with the gaps a reader will ask about and any
 * two main jobs that ran side by side. Draws nothing with fewer than two dated
 * roles, where there is no line to speak of. The gaps are the resume lint's
 * own walk (roleTimeline in src/lib/resume-lint.ts), so what this flags and
 * what the editor flags cannot differ.
 */
function Timeline({ timeline }: { timeline: RoleTimeline }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  if (timeline.bars.length < 2 || timeline.from === null || timeline.to === null) return null;
  const from = timeline.from;
  const span = Math.max(timeline.to - from + 1, 1);
  const at = (index: number) => ((index - from) / span) * 100;
  const notes = timeline.gaps.length + timeline.overlaps.length;
  const firstYear = Math.floor((from - 1) / 12);
  const lastYear = Math.floor((timeline.to - 1) / 12);
  const step = Math.max(1, Math.ceil((lastYear - firstYear + 1) / 8));
  const years: number[] = [];
  for (let year = firstYear + 1; year <= lastYear; year += step) years.push(year);

  return (
    <Card>
      <CardContent className="space-y-3 pt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h2 className="text-[15px] font-semibold tracking-tight">{t("me.timeline.title")}</h2>
          <button
            type="button"
            onClick={() => setOpen((value) => !value)}
            className="text-primary text-xs font-medium hover:underline"
            aria-expanded={open}
          >
            {open ? t("me.timeline.hide") : t("me.timeline.show")}
          </button>
        </div>
        <p className="text-muted-foreground text-xs">
          {notes === 0
            ? t("me.timeline.clean", { from: monthLabel(from, t) })
            : t("me.timeline.askAbout", {
                issues: (timeline.gaps.length > 0 && timeline.overlaps.length > 0
                  ? t("me.timeline.both", {
                      gaps: t.n("me.timeline.gaps", timeline.gaps.length),
                      overlaps: t.n("me.timeline.overlaps", timeline.overlaps.length),
                    })
                  : timeline.gaps.length > 0
                    ? t.n("me.timeline.gaps", timeline.gaps.length)
                    : t.n("me.timeline.overlaps", timeline.overlaps.length)
                ).replace(/^./, (c) => c.toUpperCase()),
              })}
          {timeline.undated.length > 0 &&
            ` ${timeline.undated.length === 1 ? t("me.timeline.undatedOne") : t("me.timeline.undatedMany", { count: timeline.undated.length })}`}
        </p>
        {notes > 0 && (
          <ul className="space-y-1.5 text-[12.5px]">
            {timeline.gaps.map((gap) => (
              <li key={`gap-${gap.from}`} className="flex gap-2">
                <span className="bg-warning-tint text-warning shrink-0 self-start rounded px-1.5 text-[11px] font-medium">{t("me.timeline.gap")}</span>
                <span>{gap.message}</span>
              </li>
            ))}
            {timeline.overlaps.map((overlap) => (
              <li key={`overlap-${overlap.ids.join("-")}`} className="flex gap-2">
                <span className="bg-muted text-muted-foreground shrink-0 self-start rounded px-1.5 text-[11px] font-medium">
                  {t("me.timeline.overlap")}
                </span>
                <span>{overlap.message}</span>
              </li>
            ))}
          </ul>
        )}
        {open && (
          <div className="space-y-1.5 pt-1">
            {timeline.bars.map((bar) => (
              <Link
                key={bar.id}
                href={`/me/${bar.id}`}
                className="group grid grid-cols-1 items-center gap-x-3 gap-y-0.5 sm:grid-cols-[minmax(0,14rem)_1fr]"
                title={`${bar.label}: ${t("me.timeline.span", { from: monthLabel(bar.start, t), to: bar.current ? t("me.timeline.now") : monthLabel(bar.end, t) })}`}
              >
                <span className="text-muted-foreground truncate text-[12px] group-hover:underline">{bar.label}</span>
                <span className="bg-muted/50 relative block h-2.5 rounded-full">
                  {timeline.gaps.map((gap) => (
                    <span
                      key={gap.from}
                      aria-hidden
                      className="bg-warning/25 absolute inset-y-0"
                      style={{ left: `${at(gap.from)}%`, width: `${((gap.to - gap.from + 1) / span) * 100}%` }}
                    />
                  ))}
                  <span
                    className={cn("absolute inset-y-0 rounded-full", bar.current ? "bg-[var(--success)]" : "bg-primary")}
                    style={{ left: `${at(bar.start)}%`, width: `${Math.max(((bar.end - bar.start + 1) / span) * 100, 1)}%` }}
                  />
                </span>
              </Link>
            ))}
            <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,14rem)_1fr]">
              <span className="hidden sm:block" />
              <span className="text-faint relative block h-4 text-[10.5px] tabular-nums">
                {years.map((year) => (
                  <span key={year} className="absolute -translate-x-1/2" style={{ left: `${at(year * 12 + 1)}%` }}>
                    {year}
                  </span>
                ))}
              </span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
