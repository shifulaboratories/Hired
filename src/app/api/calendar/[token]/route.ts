import { calendarFeedIcs, userByCalendarToken } from "@/lib/data/calendar-feed";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The calendar feed: GET /api/calendar/<token> answers an ICS document of the
 * owner's interviews, follow-ups, due tasks and offer deadlines.
 *
 * Like /api/capture/<token>, the token is a per-person credential resolved
 * through a unique index, so there is no fixed secret to compare in constant
 * time. Unlike it, this one reads — see the header of calendar-feed.ts for
 * what it does and does not carry. An unknown, revoked or suspended token gets
 * a bare 404 and nothing is recorded, so this address cannot be used to write
 * to the event log.
 *
 * `.ics` on the end is accepted and ignored, because some calendar apps refuse
 * a subscription URL that does not end in it.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const user = await userByCalendarToken(token.replace(/\.ics$/i, ""));
  if (!user) return new Response("Not found", { status: 404 });
  const body = await calendarFeedIcs(user.id);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": 'inline; filename="job-search.ics"',
      // Private, and short: a calendar that polls hourly should see today's dates.
      "Cache-Control": "private, max-age=300",
      "X-Robots-Tag": "noindex",
    },
  });
}
