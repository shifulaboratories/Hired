import Link from "next/link";
import {
  ArrowRightIcon,
  ChartNoAxesColumnIcon,
  ListChecksIcon,
  SparklesIcon,
} from "lucide-react";
import { PageHeader, PageShell } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FadeIn } from "@/components/motion";
import { SETUP_COPY } from "@/components/dashboard/setup-strip";
import { WelcomeNudge } from "@/components/onboarding/welcome-nudge";
import { SampleNotice, SampleOffer } from "@/components/dashboard/sample-data";
import { ActionInbox } from "@/components/dashboard/action-inbox";
import { CareerCard } from "@/components/career/career-card";
import { TargetsCard } from "@/components/network/targets-card";
import { Outbox } from "@/components/dashboard/outbox";
import { actionInbox } from "@/lib/data/inbox";
import { milestoneCounts } from "@/lib/data/analytics";
import { latestMilestone } from "@/lib/milestones";
import { WeekStrip } from "@/components/dashboard/week-strip";
import { MilestoneNote } from "@/components/dashboard/milestone-note";
import { getOutboundSettings, listOutbound } from "@/lib/data/outbound";
import { QuickLog } from "@/components/dashboard/quick-log";
import { TaskPanel } from "@/components/tasks/task-panel";
import { PingScheduler } from "@/components/tasks/ping-scheduler";
import type { SubjectOption } from "@/components/tasks/subject-picker";
import { AnalyticsPanel } from "@/components/analytics/analytics-panel";
import { requireUser } from "@/lib/auth";
import { setupStatus } from "@/lib/data/onboarding";
import {
  listApplications,
  listCompanyNames,
  listContacts,
  listTasks,
} from "@/lib/data/pipeline";
import { listResumeNames } from "@/lib/data/resumes";
import { getProfile, listNotes, listRoles } from "@/lib/data/me";
import { taskSubjectOf } from "@/lib/task-subject";
import { relativeDay } from "@/lib/utils";
import { civilDay, clockIn } from "@/lib/time";
import { JobFeedCard } from "@/components/feed/job-feed-card";
import { SearchPlanCard } from "@/components/plan/search-plan-card";
import { timeZoneOf } from "@/lib/data/me";
import { getT } from "@/lib/i18n-server";
import type { Translate } from "@/lib/i18n";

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
function greeting(timeZone: string, t: Translate) {
  // Their morning, not the server's. On a UTC host this used to wish somebody
  // in Los Angeles good evening over lunch.
  const { hour } = clockIn(new Date(), timeZone);
  if (hour < 12) return t("today.greeting.morning");
  if (hour < 18) return t("today.greeting.afternoon");
  return t("today.greeting.evening");
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireUser();
  const t = await getT();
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
        eyebrow={active === "today" ? greeting(zone, t) : t("today.eyebrowAnalytics")}
        title={
          active === "analytics"
            ? t("today.titleAnalytics")
            : firstName
              ? t("today.titleNamed", { name: firstName })
              : t("today.titleAnon")
        }
        description={
          active === "analytics"
            ? t("today.descAnalytics")
            : t("today.descToday")
        }
        actions={
          active === "today" ? (
            nextStep ? (
              <Button asChild variant="default">
                <Link href={SETUP_COPY[nextStep.key].href}>
                  {t(SETUP_COPY[nextStep.key].cta)} <ArrowRightIcon />
                </Link>
              </Button>
            ) : (
              <Button asChild variant="default">
                <Link href="/me?tab=resumes&new=1">
                  <SparklesIcon /> {t("today.newResume")}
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
              <ListChecksIcon /> {t("nav.today")}
            </Link>
          </TabsTrigger>
          <TabsTrigger value="analytics" asChild>
            <Link href="/?tab=analytics">
              <ChartNoAxesColumnIcon /> {t("today.tab.analytics")}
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
  const t = await getT();
  const [
    tasks,
    applications,
    inbox,
    contacts,
    companies,
    resumeNames,
    roles,
    notes,
    outboxDrafts,
    outboundSettings,
    milestones,
  ] =
    await Promise.all([
      listTasks(userId, { limit: 300 }),
      listApplications(userId, { posting: false }),
      // A week out, not just today: this is the tab you plan from, and a list
      // that only ever shows what is already late plans nothing.
      actionInbox(userId, { withinDays: 7 }),
      listContacts(userId),
      listCompanyNames(userId),
      listResumeNames(userId),
      listRoles(userId),
      listNotes(userId),
      listOutbound(userId, { status: "DRAFT", limit: 10 }),
      getOutboundSettings(userId),
      milestoneCounts(userId),
    ]);
  const milestone = latestMilestone(milestones);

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
      label: note.title || t("today.untitledNote"),
    })),
  ];

  const inboxRows = inbox.items.map(({ dueAt, ...item }) => ({
    ...item,
    due: dueAt ? relativeDay(dueAt, zone, t) : "",
  }));

  return (
    <>
      {/* The first-run nudges belong to this tab, not to the page. Analytics
          is about the search; three onboarding cards above its tab strip
          pushed the thing you came for under the fold. */}
      {setup.sample.loaded && <SampleNotice className="mb-5" />}
      {setup.outstanding && <WelcomeNudge status={setup} />}
      {setup.offerSample && <SampleOffer className="mt-4" />}

      {/* Above the list, because reporting what happened is the thing you came
          here to do; the list is what you work down afterwards. It takes any
          paste now, not just a line about a job: a link or a resume is the
          first thing an empty account needs, so it shows from the start and
          only its wording changes once there is a board to log against. */}
      <QuickLog hasApplications={applications.length > 0} />

      {/* Above the review queue, because this one is a message with somebody
          else's name on it waiting on one word, and because the click here is
          the only thing standing between a drafted message and a real person's
          inbox. Draws nothing when there are no drafts, which is most days. */}
      <div id="outbox" className="scroll-mt-20" />
      <Outbox
        rows={outboxDrafts.map((row) => ({
          id: row.id,
          subject: row.subject,
          body: row.body,
          toEmail: row.toEmail,
          contactName: row.contact?.name ?? row.toEmail,
          fromEmail: row.account?.email ?? "",
          application: row.application
            ? t("today.roleAt", { role: row.application.roleTitle, company: row.application.company })
            : "",
          status: row.status,
          error: row.error,
        }))}
        blockedBecause={outboundSettings.blockedBecause}
      />

      {/* One queue for everything waiting on you: proposals, drafts, offer
          deadlines, follow-ups, pings, mail to read and the best matches, overdue first. It replaced the review
          queue and the chase list, which were the same question asked twice. */}
      {milestone && <MilestoneNote milestone={milestone} interviews={milestones.interviews} />}

      {/* The next seven days, one square a day. Draws nothing on an empty week. */}
      <WeekStrip userId={userId} zone={zone} />

      <ActionInbox rows={inboxRows} />

      {/* The rest of the jobs feed: the strongest few are already in the
          inbox above, so this skips them. Draws nothing without boards or a
          plan, and nothing when the inbox already holds every match. */}
      <div className="mt-4">
        <JobFeedCard
          userId={userId}
          skip={inbox.items.filter((item) => item.kind === "feed").map((item) => item.id)}
        />
      </div>

      <FadeIn>
        <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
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
            {/* The week against the search plan; it replaced the browser-only
                weekly target, because a number the Friday retro reads is
                career data, not a display preference. */}
            <SearchPlanCard userId={userId} />
            <CareerCard userId={userId} />
            <TargetsCard userId={userId} />
            <Card>
              <CardHeader>
                <CardTitle className="text-[15px]">{t("today.pingSomeone")}</CardTitle>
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
