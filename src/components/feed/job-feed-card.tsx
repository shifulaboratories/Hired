import { listFeed } from "@/lib/data/feed";
import { JobFeedList, type FeedRow } from "@/components/feed/job-feed-list";

/**
 * The matched jobs feed on Today: the best few roles the watched boards turned
 * up that fit the search plan, each with its score and the reason that matters
 * most. A server component, so Today mounts it with one prop and pays for one
 * read; the buttons live in JobFeedList.
 *
 * Draws nothing at all until there is something to show or a reason to show
 * the empty state: a person with no watched boards and no plan has not asked
 * for a feed, and a card saying so every morning would be noise.
 */
export async function JobFeedCard({
  userId,
  limit = 5,
  skip = [],
}: {
  userId: string;
  limit?: number;
  /** Rows already shown elsewhere on the page — Today's inbox carries the top few. */
  skip?: string[];
}) {
  const feed = await listFeed(userId, { limit: limit + skip.length });
  if (feed.items.length === 0 && feed.boards === 0 && !feed.plan.exists)
    return null;
  const items = feed.items.filter((item) => !skip.includes(item.id)).slice(0, limit);
  // Everything is already in the inbox above: a second card saying so is noise.
  if (items.length === 0 && feed.items.length > 0) return null;

  const rows: FeedRow[] = items.map((item) => ({
    id: item.id,
    title: item.title,
    company: item.company,
    location: item.location || item.workMode,
    url: item.url,
    score: item.score,
    reason:
      item.reasons.find((reason) => !reason.startsWith("Title")) ??
      item.reasons[0] ??
      "",
    pay:
      item.salaryMax !== null
        ? `${item.salaryMin !== null && item.salaryMin !== item.salaryMax ? `${shortK(item.salaryMin)}–` : ""}${shortK(item.salaryMax)}${item.salaryCurrency && item.salaryCurrency !== "USD" ? ` ${item.salaryCurrency}` : ""}`
        : "",
    belowFloor: item.belowFloor,
    missing: item.missing.slice(0, 3),
  }));

  return (
    <JobFeedList
      rows={rows}
      total={feed.total - (feed.items.length - items.length)}
      note={items.length === 0 ? feed.note : ""}
    />
  );
}

function shortK(value: number) {
  return value >= 1_000 ? `${Math.round(value / 1_000)}k` : String(value);
}
