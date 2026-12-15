import Link from "next/link";
import { listSchedule } from "@/lib/data/schedule";
import type { ScheduleEntry } from "@/lib/data/pipeline";
import { civilDay, endOfDay, startOfDay } from "@/lib/time";
import { getT } from "@/lib/i18n-server";
import { INTL_TAG } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * The next seven days at a glance, above the inbox: one square a day, with
 * what is on it. It reads listSchedule, the same merge list_schedule hands an
 * assistant, so "what does my week look like" gets one answer whichever way it
 * is asked. Logged activity is left out (it is the past, not the plan) and so
 * are ticked tasks. Draws nothing when the whole week is empty: an empty strip
 * is seven boxes saying nothing.
 */

/** Interviews and offer deadlines first: they are the ones that do not move. */
const ORDER: Record<ScheduleEntry["kind"], number> = {
  INTERVIEW: 0,
  OFFER: 1,
  MEETING: 2,
  FOLLOW_UP: 3,
  TASK: 4,
  ACTIVITY: 5,
};

const DOT: Record<ScheduleEntry["kind"], string> = {
  INTERVIEW: "bg-primary",
  OFFER: "bg-[var(--success)]",
  MEETING: "bg-primary/60",
  FOLLOW_UP: "bg-[var(--warning)]",
  TASK: "bg-muted-foreground/60",
  ACTIVITY: "bg-muted-foreground/40",
};

const SHOWN = 3;

export async function WeekStrip({ userId, zone }: { userId: string; zone: string }) {
  const now = new Date();
  const from = startOfDay(zone, now);
  const to = endOfDay(zone, 6, now);
  const entries = (await listSchedule(userId, from, to)).filter(
    (entry) => entry.kind !== "ACTIVITY" && entry.done !== true,
  );
  if (entries.length === 0) return null;
  const t = await getT();
  const weekday = new Intl.DateTimeFormat(INTL_TAG[t.locale], { ...(zone ? { timeZone: zone } : {}), weekday: "short" });
  const dayOfMonth = new Intl.DateTimeFormat(INTL_TAG[t.locale], { ...(zone ? { timeZone: zone } : {}), day: "numeric" });

  const days = Array.from({ length: 7 }, (_, offset) => {
    const at = new Date(from.getTime() + offset * 86_400_000 + 12 * 3_600_000);
    const key = civilDay(at, zone);
    return {
      key,
      weekday: offset === 0 ? t("date.today") : weekday.format(at),
      date: dayOfMonth.format(at),
      items: entries
        .filter((entry) => civilDay(entry.date, zone) === key)
        .sort((a, b) => ORDER[a.kind] - ORDER[b.kind] || a.date.getTime() - b.date.getTime()),
    };
  });

  return (
    <section aria-label={t("today.week.label")} className="mt-4 max-w-full min-w-0 overflow-hidden">
      <ol className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 md:grid md:grid-cols-7 md:overflow-visible">
        {days.map((day, index) => (
          <li
            key={day.key}
            className={cn(
              "bg-card min-w-[8.5rem] shrink-0 snap-start rounded-lg border px-2.5 py-2 md:min-w-0",
              index === 0 && "border-primary/40",
            )}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className={cn("text-[12px] font-medium", index === 0 ? "text-primary" : "text-muted-foreground")}>
                {day.weekday}
              </span>
              <span className="text-faint text-[11px] tabular-nums">{day.date}</span>
            </div>
            {day.items.length === 0 ? (
              <p className="text-faint mt-1.5 text-[11.5px]">{t("today.week.nothing")}</p>
            ) : (
              <ul className="mt-1.5 space-y-1">
                {day.items.slice(0, SHOWN).map((item) => (
                  <li key={`${item.kind}:${item.id}`} className="flex min-w-0 items-center gap-1.5 text-[11.5px]">
                    <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", DOT[item.kind])} />
                    {item.applicationId ? (
                      <Link href={`/applications/${item.applicationId}`} className="truncate hover:underline">
                        {item.title}
                      </Link>
                    ) : item.contactId ? (
                      <Link href={`/crm/contacts/${item.contactId}`} className="truncate hover:underline">
                        {item.title}
                      </Link>
                    ) : (
                      <span className="truncate">{item.title}</span>
                    )}
                  </li>
                ))}
                {day.items.length > SHOWN && (
                  <li className="text-faint text-[11px]">
                    <Link href="/applications?view=calendar" className="hover:underline">
                      {t("today.week.more", { count: day.items.length - SHOWN })}
                    </Link>
                  </li>
                )}
              </ul>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}
