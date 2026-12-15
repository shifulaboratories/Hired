import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeftIcon, ExternalLinkIcon, MapPinIcon, VideoIcon } from "lucide-react";
import { PageShell, PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { AskAssistant } from "@/components/ask-assistant";
import { requireUser } from "@/lib/auth";
import type { InterviewFormat } from "@prisma/client";
import { interviewBriefing } from "@/lib/data/interviews";
import { searchMe, timeZoneOf } from "@/lib/data/me";
import { hostZone } from "@/lib/time";
import { INTL_TAG, type MessageKey } from "@/lib/i18n";
import { getT } from "@/lib/i18n-server";

const FORMAT_KEY = {
  PHONE: "application.format.phone",
  VIDEO: "application.format.video",
  ONSITE: "application.format.onsite",
  TAKE_HOME: "application.format.takeHome",
  PAIRING: "application.format.pairing",
  PANEL: "application.format.panel",
  OTHER: "application.format.misc",
} as const satisfies Record<InterviewFormat, MessageKey>;

export const dynamic = "force-dynamic";

/**
 * The page to open on a phone in the lobby.
 *
 * Everything here already exists on the application screen or behind
 * `prep_interview`; what this adds is one short, readable column in the order
 * somebody needs it ten minutes before they walk in: when and where, who,
 * what the company is, the stories worth telling, what this employer asked
 * last time, and what to ask them. It reads through `interviewBriefing`, the
 * same function the tool uses, so the two can never disagree about a round.
 *
 * The stories are search hits from Me against the role title — the person's
 * own words, never generated — and only hits marked as evidence are shown.
 */
export default async function InterviewDayPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;

  let briefing: Awaited<ReturnType<typeof interviewBriefing>>;
  try {
    briefing = await interviewBriefing(user.id, { applicationId: id });
  } catch {
    notFound();
  }

  // The next round still to happen, else the latest one on file.
  const now = Date.now();
  const rounds = briefing.history;
  const upcoming = rounds
    .filter((round) => round.scheduledAt && round.scheduledAt.getTime() >= now - 3 * 3600_000)
    .sort((a, b) => a.scheduledAt!.getTime() - b.scheduledAt!.getTime())[0];
  const round = upcoming ?? rounds[0] ?? null;

  const [zone, hits, t] = await Promise.all([
    timeZoneOf(user.id),
    searchMe(user.id, briefing.application.roleTitle, 12, { meaning: true }).catch(() => []),
    getT(),
  ]);
  const tz = zone || hostZone();
  const stories = hits.filter((hit) => hit.use === "evidence" && hit.kind !== "profile").slice(0, 3);

  const location = round?.location?.trim() ?? "";
  const isLink = /^https?:\/\//i.test(location);
  const company = briefing.company;
  const askThem = briefing.employerQuestions
    .filter((entry) => entry.kind === "MINE")
    .slice(0, 5);
  const asked = briefing.employerQuestions.filter((entry) => entry.kind !== "MINE").slice(0, 6);

  return (
    <PageShell className="max-w-2xl">
      <Button asChild variant="ghost" size="sm" className="text-muted-foreground -ml-2 mb-4">
        <Link href={`/applications/${id}`}>
          <ArrowLeftIcon /> {company.name}
        </Link>
      </Button>

      <PageHeader
        eyebrow={t("application.day.eyebrow")}
        title={`${company.name}, ${briefing.application.roleTitle}`}
        description={
          round
            ? [
                round.label || t("stage.round", { round: String(round.round) }),
                t(FORMAT_KEY[round.format]),
                round.scheduledAt
                  ? new Intl.DateTimeFormat(INTL_TAG[t.locale], {
                      ...(tz ? { timeZone: tz } : {}),
                      weekday: "short",
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    }).format(round.scheduledAt)
                  : t("application.day.noTime"),
                round.durationMins ? t("application.day.minutes", { count: round.durationMins }) : null,
              ]
                .filter(Boolean)
                .join(" · ")
            : t("application.day.noRound")
        }
      />

      <div className="space-y-6">
        {location ? (
          <Section title={t("application.day.where")}>
            {isLink ? (
              <Button asChild size="lg" className="w-full sm:w-auto">
                <a href={location} target="_blank" rel="noreferrer">
                  <VideoIcon /> {t("application.day.join")}
                </a>
              </Button>
            ) : (
              <a
                className="inline-flex items-center gap-1.5 underline underline-offset-4"
                href={`https://maps.google.com/?q=${encodeURIComponent(location)}`}
                target="_blank"
                rel="noreferrer"
              >
                <MapPinIcon className="size-4" /> {location}
              </a>
            )}
          </Section>
        ) : null}

        <Section title={t("application.day.who")}>
          {round && round.interviewers.length > 0 ? (
            <ul className="space-y-1.5">
              {round.interviewers.map((person) => (
                <li key={person.id}>
                  <Link className="font-medium hover:underline" href={`/crm/contacts/${person.id}`}>
                    {person.name}
                  </Link>
                  {person.title ? <span className="text-muted-foreground"> · {person.title}</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{round ? t("application.day.nobodyRound") : t("application.day.nobodyYet")}</Empty>
          )}
        </Section>

        <Section title={t("application.day.company")}>
          {company.notes ? (
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{clip(company.notes, 900)}</p>
          ) : (
            <Empty>{t("application.day.noResearch")}</Empty>
          )}
          {company.website ? (
            <a
              className="text-muted-foreground mt-2 inline-flex items-center gap-1 text-sm hover:underline"
              href={company.website.startsWith("http") ? company.website : `https://${company.website}`}
              target="_blank"
              rel="noreferrer"
            >
              {company.website.replace(/^https?:\/\//, "")} <ExternalLinkIcon className="size-3" />
            </a>
          ) : null}
        </Section>

        {round?.prep ? (
          <Section title={t("application.day.prep")}>
            <p className="whitespace-pre-wrap text-sm leading-relaxed">{round.prep}</p>
          </Section>
        ) : null}

        <Section title={t("application.day.stories")}>
          {stories.length > 0 ? (
            <ol className="space-y-3">
              {stories.map((story) => (
                <li key={`${story.kind}:${story.id}`} className="text-sm">
                  <p className="font-medium">{story.title}</p>
                  {story.subtitle ? <p className="text-muted-foreground text-xs">{story.subtitle}</p> : null}
                  <p className="mt-1 leading-relaxed">{story.excerpt}</p>
                </li>
              ))}
            </ol>
          ) : (
            <Empty>{t("application.day.noStories")}</Empty>
          )}
        </Section>

        {asked.length > 0 ? (
          <Section title={t("application.day.askedBefore", { company: company.name })}>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {asked.map((entry) => (
                <li key={entry.key}>{entry.question}</li>
              ))}
            </ul>
          </Section>
        ) : null}

        <Section title={t("application.day.askThem")}>
          {askThem.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {askThem.map((entry) => (
                <li key={entry.key}>{entry.question}</li>
              ))}
            </ul>
          ) : (
            <Empty>{t("application.day.noneWritten")}</Empty>
          )}
        </Section>

        {briefing.tasks.length > 0 ? (
          <Section title={t("application.day.stillOnList")}>
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {briefing.tasks.map((task) => (
                <li key={task.id}>{task.title}</li>
              ))}
            </ul>
          </Section>
        ) : null}

        <AskAssistant
          className="mx-auto"
          say={[
            t("application.day.sayPrep", { company: company.name }),
            t("application.day.sayLastTime", { company: company.name }),
          ]}
        />
      </div>
    </PageShell>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-border/70 border-t pt-4">
      <h2 className="text-muted-foreground mb-2 text-[11.5px] font-medium uppercase tracking-wide">{title}</h2>
      {children}
    </section>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-faint text-sm">{children}</p>;
}

function clip(text: string, max: number) {
  return text.length > max ? `${text.slice(0, max).trimEnd()}…` : text;
}
