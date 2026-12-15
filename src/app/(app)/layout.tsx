import { requireUser } from "@/lib/auth";
import { chromeProfile } from "@/lib/data/me";
import { Shell } from "@/components/shell";
import { relativeDay } from "@/lib/utils";
import { dueNow } from "@/lib/data/schedule";
import { WelcomeTour } from "@/components/onboarding/welcome-tour";
import { Pwa } from "@/components/pwa";
import { recordUsage } from "@/lib/data/usage";
import { ViewerZoneProvider } from "@/components/viewer-zone";
import { hostZone } from "@/lib/time";
import { getSettings, assistantIsConfigured } from "@/lib/settings";
import { getAssistantKey } from "@/lib/data/assistant";
import { headers } from "next/headers";
import { LocaleProvider } from "@/components/locale";
import { resolveLocale, translator } from "@/lib/i18n";

export const dynamic = "force-dynamic";

/**
 * The chrome, and as little else as possible.
 *
 * This used to assemble the command palette's index too — three content
 * queries on every single navigation, for a dialog most navigations never
 * open, and three hand-written `where: { userId }` clauses outside
 * src/lib/data/. The palette fetches its own index when it opens now.
 */
export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  // Not awaited: one upsert of a counter for the admin's usage chart.
  recordUsage(user.id, "page");

  const [due, profile, settings, ownKey, requestHeaders] = await Promise.all([
    dueNow(user.id),
    chromeProfile(user.id),
    // One indexed read of a table with a couple of dozen rows, in the same
    // Promise.all as the two that were already here — so it costs a navigation
    // nothing, and the button it decides is never rendered on an instance that
    // has no key, which is the state every instance starts in.
    getSettings(),
    // Their own key turns the drawer on whether or not the instance has one.
    getAssistantKey(user.id),
    headers(),
  ]);
  // Their choice, else the browser's, else English. See src/lib/i18n.ts.
  const locale = resolveLocale(
    profile?.language,
    requestHeaders.get("accept-language"),
  );

  // Flattened here rather than in the bell: the shell is a client component,
  // and a Date crossing that boundary is one more thing that can format
  // differently on the two sides of a hydration.
  // Empty until the browser seeds it, and empty means the server's own clock —
  // which is what every date in this app was computed against before this.
  //
  // Resolved to a name before it goes any further, because it is about to reach
  // client components: "" means the machine's zone on the server and the
  // reader's in the browser, which is two different answers for one render.
  const stored = profile?.timeZone ?? "";
  const zone = stored || hostZone();
  const notices = [
    ...due.offers,
    ...due.followUps,
    ...due.pings,
    ...due.tasks,
  ].map((item) => ({
    kind: item.kind,
    id: item.id,
    title: item.title,
    detail: item.detail,
    due: relativeDay(item.dueAt, zone, translator(locale)),
    overdue: item.overdue,
  }));

  return (
    <LocaleProvider locale={locale}>
      <ViewerZoneProvider zone={zone} stored={stored}>
        <Shell
          assistant={assistantIsConfigured(settings) || ownKey.set}
          notices={notices}
          user={{
            name: user.name,
            email: user.email,
            role: user.role,
            photo: profile?.photo ?? "",
          }}
        >
          {children}
        </Shell>

        {/* In the layout rather than on a page: it is the first thing somebody
          sees whichever screen they land on, and a first-run tour that only
          fires on one route is a first-run tour that misses half the people.
          Null means never seen — including for every account that predates the
          column, which is the right answer for a feature whose job is to
          explain what the app is. */}
        <WelcomeTour open={profile?.tourSeenAt == null} />
        <Pwa />
      </ViewerZoneProvider>
    </LocaleProvider>
  );
}
