import Link from "next/link";
import {
  ArrowRightIcon,
  CalendarClockIcon,
  ChartNoAxesColumnIcon,
  ListChecksIcon,
  SparklesIcon,
} from "lucide-react";
import { PageHeader, PageShell } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FadeIn } from "@/components/motion";
import { Term } from "@/components/term";
import { FollowUpList } from "@/components/dashboard/follow-up-list";
import { SETUP_COPY, SetupStrip } from "@/components/dashboard/setup-strip";
import { SampleNotice, SampleOffer } from "@/components/dashboard/sample-data";
import { ReviewQueue } from "@/components/dashboard/review-queue";
import { CareerCard } from "@/components/career/career-card";
import { TargetsCard } from "@/components/network/targets-card";
import { MailCard } from "@/components/mail/mail-card";
import { Outbox } from "@/components/dashboard/outbox";
import { listProposals, PROPOSAL_LABEL } from "@/lib/data/proposals";
import { getOutboundSettings, listOutbound } from "@/lib/data/outbound";
import { QuickLog } from "@/components/dashboard/quick-log";
import { TaskPanel } from "@/components/tasks/task-panel";
import { PingScheduler } from "@/components/tasks/ping-scheduler";
import type { SubjectOption } from "@/components/tasks/subject-picker";
import { AnalyticsPanel } from "@/components/analytics/analytics-panel";
import { requireUser } from "@/lib/auth";
import { setupStatus } from "@/lib/data/onboarding";
import {
  contactFollowUpsDue,
  followUpsDue,
  listApplications,
  listCompanyNames,
  listContacts,
  listTasks,
} from "@/lib/data/pipeline";
import { listResumeNames } from "@/lib/data/resumes";
import { getProfile, listNotes, listRoles } from "@/lib/data/me";
import { taskSubjectOf } from "@/lib/task-subject";
import { relativeDay } from "@/lib/utils";
import { civilDay, clockIn, endOfDay, startOfWeek } from "@/lib/time";
import { applicationsSentSince } from "@/lib/data/weekly";
import { WeeklyTarget } from "@/components/dashboard/weekly-target";
import { offersDueBy } from "@/lib/data/offers";
import { timeZoneOf } from "@/lib/data/me";
import type { Stage } from "@prisma/client";

export const dynamic = "force-dynamic";

/**
 * The front door: what you owe, and — one tab over — how it is going.
 *
 * Two tabs rather than two screens, because they are the same question at two
 * altitudes and a rail entry for the second one made it a place you had to
 * decide to visit. The numbers were the front door once and that was worse
 * still: you open this app to do the next thing, not to read your own
 * statistics.
 *
 * `?tab=` is an address, matching Me and Settings, so a tab can be linked to
 * and the browser's Back button walks them. It also means each tab loads only
 * its own data — the list is nine reads and the funnel is five, and nobody
 * should pay for both to look at one.
 */
const TABS = ["today", "analytics"] as const;
type Tab = (typeof TABS)[number];

/** Morning, afternoon or evening, on the server's clock. */
function greeting(timeZone: string) {
  // Their morning, not the server's. On a UTC host this used to wish somebody
  // in Los Angeles good evening over lunch.
  const { hour } = clockIn(new Date(), timeZone);
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const params = await searchParams;
  const asked = params.tab;
  const tab = Array.isArray(asked) ? asked[0] : asked;
  const active: Tab = TABS.includes(tab as Tab) ? (tab as Tab) : "today";

  // Only what this tab needs. Analytics reads none of it, and reading it
  // anyway is how a tab strip quietly costs as much as both tabs.
  const today =
    active === "today"
      ? await Promise.all([getProfile(user.id), setupStatus(user.id)])
      : null;
  const firstName = today ? (today[0].fullName.trim().split(/\s+/)[0] ?? "") : "";
  // Analytics does not read the profile, so it asks for the one field it needs
  // rather than paying for the whole row to say "Your search".
  const zone = today ? today[0].timeZone : await timeZoneOf(user.id);
  // "New resume" with nothing in Me builds an empty page. Until there is
  // something to write from, the page's one button is the next setup step.
  const setup = today?.[1];
  const historyDone = setup?.steps.some((step) => step.key === "history" && step.done) ?? true;
  const nextStep = historyDone
    ? null
    : (setup?.steps.find((step) => step.key !== "connect" && !step.done) ?? null);

  return (
    <PageShell>
      <PageHeader
        eyebrow={active === "today" ? greeting(zone) : "Your search"}
        title={
          active === "analytics"
            ? "How the search is going"
            : firstName
              ? `Let's go, ${firstName}.`
              : "What you owe yourself."
        }
        description={
          active === "analytics"
            ? "The shape of it, not the to-do list: what is still open, how many come back to you, and where the rest stop."
            : "The things you wrote down, and the follow-ups that have come round. Your assistant can read and write this list too."
        }
        actions={
          active === "today" ? (
            nextStep ? (
              <Button asChild variant="default">
                <Link href={SETUP_COPY[nextStep.key].href}>
                  {SETUP_COPY[nextStep.key].cta} <ArrowRightIcon />
                </Link>
              </Button>
            ) : (
              <Button asChild variant="default">
                <Link href="/me?tab=resumes&new=1">
                  <SparklesIcon /> New resume
                </Link>
              </Button>
            )
          ) : null
        }
      />

      {/* Controlled by the URL: every trigger is a link, so the browser's own
          history is the tab state and either tab can be linked to directly. */}
      <Tabs value={active}>
        <TabsList className="mb-5">
          <TabsTrigger value="today" asChild>
            <Link href="/">
              <ListChecksIcon /> Today
            </Link>
          </TabsTrigger>
          <TabsTrigger value="analytics" asChild>
            <Link href="/?tab=analytics">
              <ChartNoAxesColumnIcon /> Analytics
            </Link>
          </TabsTrigger>
        </TabsList>

        <TabsContent value={active}>
          {today ? (
            <TodayTab userId={user.id} setup={today[1]} zone={zone} />
          ) : (
            <AnalyticsPanel userId={user.id} />
          )}
        </TabsContent>
      </Tabs>
    </PageShell>
  );
}

/**
 * Everything you owe, as one worked list.
 *
 * Two columns, deliberately not merged. Tasks are things you wrote down and
 * can tick off; the chase list is dates the app worked out for you — a
 * follow-up that has come round, a person you said you would ping. Ticking a
 * task and logging a chase mean different things, so they stay side by side
 * rather than interleaved into one column of look-alike rows.
 */
async function TodayTab({
  userId,
  setup,
  zone,
}: {
  userId: string;
  setup: Awaited<ReturnType<typeof setupStatus>>;
  /** The reader's calendar, so "Today" on this list means their today. */
  zone: string;
}) {
  const [
    tasks,
    applications,
    followUps,
    contactPings,
    contacts,
    companies,
    resumeNames,
    roles,
    notes,
    queued,
    outboxDrafts,
    outboundSettings,
    offerDeadlines,
    sentThisWeek,
  ] =
    await Promise.all([
      listTasks(userId, { limit: 300 }),
      listApplications(userId, { posting: false }),
      // A week out, not just today: this is the tab you plan from, and a list
      // that only ever shows what is already late plans nothing.
      followUpsDue(userId, 7),
      contactFollowUpsDue(userId, 7),
      listContacts(userId),
      listCompanyNames(userId),
      listResumeNames(userId),
      listRoles(userId),
      listNotes(userId),
      listProposals(userId),
      listOutbound(userId, { status: "DRAFT", limit: 10 }),
      getOutboundSettings(userId),
      offersDueBy(userId, endOfDay(zone, 7)),
      applicationsSentSince(userId, startOfWeek(zone)),
    ]);

  // Everything a task can be about, in one list for the picker. Built here
  // rather than in the client so the six reads happen once per page rather
  // than once per popover.
  const subjects: SubjectOption[] = [
    ...applications.map((application) => ({
      kind: "application" as const,
      id: application.id,
      label: application.roleTitle,
      hint: application.company.name,
    })),
    ...contacts.map((contact) => ({
      kind: "contact" as const,
      id: contact.id,
      label: contact.name,
      hint: contact.title || undefined,
    })),
    ...companies.map((company) => ({
      kind: "company" as const,
      id: company.id,
      label: company.name,
    })),
    ...resumeNames.map((resume) => ({
      kind: "resume" as const,
      id: resume.id,
      label: resume.name,
    })),
    ...roles.map((role) => ({
      kind: "role" as const,
      id: role.id,
      label: role.title,
      hint: role.company || undefined,
    })),
    ...notes.map((note) => ({
      kind: "note" as const,
      id: note.id,
      label: note.title || "Untitled note",
    })),
  ];

  const now = new Date();
  const chase = [
    ...followUps.map((application) => ({
      id: application.id,
      company: application.company.name,
      roleTitle: application.roleTitle,
      stage: application.stage as Stage | null,
      dueAt: application.nextFollowUpAt,
      kind: "application" as const,
    })),
    ...contactPings.map((contact) => ({
      id: contact.id,
      company: contact.name,
      roleTitle:
        [contact.title, ...contact.companies.map((company) => company.name)]
          .filter(Boolean)
          .join(" · ") || "Contact",
      stage: null,
      dueAt: contact.nextFollowUpAt,
      kind: "contact" as const,
    })),
    // The respond-by dates the bell already counts. Today said "what you owe"
    // and left out the one deadline that cannot be snoozed.
    ...offerDeadlines.map((offer) => ({
      id: offer.applicationId,
      company: offer.application.company.name,
      roleTitle: offer.application.roleTitle,
      stage: null,
      dueAt: offer.respondBy,
      kind: "offer" as const,
    })),
  ]
    .sort((a, b) => (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0))
    .map((item) => ({
      ...item,
      due: relativeDay(item.dueAt, zone),
      overdue: item.dueAt !== null && item.dueAt < now,
    }));

  const overdue = chase.filter((item) => item.overdue).length;

  return (
    <>
      {/* The first-run nudges belong to this tab, not to the page. Analytics
          is about the search; three onboarding cards above its tab strip
          pushed the thing you came for under the fold. */}
      {setup.sample.loaded && <SampleNotice className="mb-5" />}
      {setup.outstanding && <SetupStrip status={setup} />}
      {setup.offerSample && <SampleOffer className="mt-4" />}

      {/* Above the list, because reporting what happened is the thing you came
          here to do; the list is what you work down afterwards. It takes any
          paste now, not just a line about a job: a link or a resume is the
          first thing an empty account needs, so it shows from the start and
          only its wording changes once there is a board to log against. */}
      <QuickLog hasApplications={applications.length > 0} />
      <div className="mt-2 flex justify-end">
        <WeeklyTarget sent={sentThisWeek} />
      </div>

      {/* Above the review queue, because this one is a message with somebody
          else's name on it waiting on one word, and because the click here is
          the only thing standing between a drafted message and a real person's
          inbox. Draws nothing when there are no drafts, which is most days. */}
      <Outbox
        rows={outboxDrafts.map((row) => ({
          id: row.id,
          subject: row.subject,
          body: row.body,
          toEmail: row.toEmail,
          contactName: row.contact?.name ?? row.toEmail,
          fromEmail: row.account?.email ?? "",
          application: row.application ? `${row.application.roleTitle} at ${row.application.company}` : "",
          status: row.status,
          error: row.error,
        }))}
        blockedBecause={outboundSettings.blockedBecause}
      />

      {/* Above the day's work, because this is somebody else's reading of your
          inbox waiting on one word from you, and it goes stale. Draws nothing
          when the queue is empty, which is most days. */}
      <ReviewQueue
        proposals={queued.map((proposal) => ({
          id: proposal.id,
          kind: proposal.kind,
          label: PROPOSAL_LABEL[proposal.kind],
          summary: proposal.summary,
          evidence: proposal.evidence,
          source: proposal.source,
          outcome: proposal.outcome,
          application: proposal.application
            ? {
                id: proposal.application.id,
                company: proposal.application.company.name,
                roleTitle: proposal.application.roleTitle,
              }
            : null,
          contact: proposal.contact,
        }))}
      />

      {/* Mail the sweep matched and nobody read: the queue above is what the
          reading turns into. Draws nothing when the list is empty. */}
      <div className="mt-4">
        <MailCard userId={userId} />
      </div>

      <FadeIn>
        <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <TaskPanel
            tasks={tasks.map((task) => ({
              id: task.id,
              title: task.title,
              detail: task.detail,
              dueISO: task.dueAt?.toISOString() ?? "",
              dueDate: task.dueAt ? civilDay(task.dueAt, zone) : "",
              done: task.done,
              subject: taskSubjectOf(task),
            }))}
            subjects={subjects}
          />

          <div className="space-y-4">
            {/* Career mode and network paths: each reads its own data and
                draws nothing until there is something to say. */}
            <CareerCard userId={userId} />
            <TargetsCard userId={userId} />
            <Card>
              <CardHeader className="flex-row items-center justify-between">
                <CardTitle className="flex items-center gap-2 text-[15px]">
                  <CalendarClockIcon className="text-muted-foreground size-4" />
                  <Term word="chase" />
                </CardTitle>
                {overdue > 0 && (
                  <span className="text-destructive nums text-[12px] font-medium">
                    {overdue} overdue
                  </span>
                )}
              </CardHeader>
              <CardContent>
                <FollowUpList items={chase} started={applications.some((a) => a.nextFollowUpAt) || contacts.some((c) => c.nextFollowUpAt)} />
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-[15px]">Ping someone</CardTitle>
              </CardHeader>
              <CardContent>
                <PingScheduler
                  contacts={contacts.map((contact) => ({
                    id: contact.id,
                    name: contact.name,
                    detail:
                      [contact.title, ...contact.companies.map((company) => company.name)]
                        .filter(Boolean)
                        .join(" · ") || "",
                  }))}
                />
              </CardContent>
            </Card>
          </div>
        </div>
      </FadeIn>
    </>
  );
}
