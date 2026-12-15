import type { UsageReport } from "@/lib/data/usage";

/**
 * The instance usage dashboard: who is using this, how much, and how big the
 * database has got. Server-rendered from instanceUsage, the same report
 * admin_instance_stats returns with `days`. Accounts appear by email and
 * activity counts only — never what anybody did.
 *
 * Two single-measure bar charts rather than one with two axes, each with a
 * per-bar hover and the table below as the readable version.
 */
export function UsagePanel({ usage }: { usage: UsageReport }) {
  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Tile label="Active today" value={usage.active.today} />
        <Tile label="Active this week" value={usage.active.week} />
        <Tile label="Active this month" value={usage.active.month} />
        <Tile label={`Tool calls, ${usage.days} days`} value={usage.totals.toolCalls} hint={`${usage.totals.apiCalls} through the API`} />
      </div>

      <Bars
        title="People active per day"
        unit="people"
        points={usage.series.map((day) => ({ label: day.day, value: day.activePeople }))}
      />
      <Bars
        title="Tool calls per day"
        unit="calls"
        points={usage.series.map((day) => ({ label: day.day, value: day.toolCalls }))}
      />

      <section className="space-y-2">
        <h3 className="text-[13.5px] font-medium">Most active accounts</h3>
        {usage.people.length === 0 ? (
          <p className="text-muted-foreground text-[13px]">Nobody has done anything in this window yet.</p>
        ) : (
          <table className="w-full text-[13px]">
            <thead className="text-muted-foreground text-left text-[12px]">
              <tr>
                <th className="py-1 font-normal">Account</th>
                <th className="py-1 text-right font-normal">Days active</th>
                <th className="py-1 text-right font-normal">Tool calls</th>
                <th className="py-1 text-right font-normal">Screens</th>
                <th className="py-1 text-right font-normal">Last active</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {usage.people.map((person) => (
                <tr key={person.email} className="border-t">
                  <td className="py-1.5">{person.name || person.email}</td>
                  <td className="py-1.5 text-right">{person.activeDays}</td>
                  <td className="py-1.5 text-right">{person.toolCalls}</td>
                  <td className="py-1.5 text-right">{person.pageViews}</td>
                  <td className="py-1.5 text-right">{person.lastActive}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <div className="grid grid-cols-1 gap-8 md:grid-cols-2">
        <section className="space-y-2">
          <h3 className="text-[13.5px] font-medium">Most called tools, last 7 days</h3>
          <ul className="space-y-1 text-[13px] tabular-nums">
            {usage.topTools.map((tool) => (
              <li key={tool.tool} className="flex justify-between gap-3">
                <code className="text-[12px]">{tool.tool}</code>
                <span>
                  {tool.calls}
                  {tool.failed > 0 && <span className="text-muted-foreground"> · {tool.failed} failed</span>}
                </span>
              </li>
            ))}
            {usage.topTools.length === 0 && <li className="text-muted-foreground">No tool calls yet.</li>}
          </ul>
        </section>
        <section className="space-y-2">
          <h3 className="text-[13.5px] font-medium">
            Database, {formatBytes(usage.storage.databaseBytes)}
          </h3>
          <ul className="space-y-1 text-[13px] tabular-nums">
            {usage.storage.tables.map((table) => (
              <li key={table.table} className="flex justify-between gap-3">
                <span>{table.table}</span>
                <span className="text-muted-foreground">
                  {formatBytes(table.bytes)} · {table.rows.toLocaleString()} rows
                </span>
              </li>
            ))}
          </ul>
          <p className="text-muted-foreground text-[12px]">
            Attachments take {formatBytes(usage.storage.attachmentBytes)} of that.
          </p>
        </section>
      </div>
    </div>
  );
}

function Tile({ label, value, hint }: { label: string; value: number; hint?: string }) {
  return (
    <div className="rounded-xl border px-4 py-3">
      <p className="text-muted-foreground text-[12px]">{label}</p>
      <p className="text-2xl font-semibold tabular-nums">{value.toLocaleString()}</p>
      {hint && <p className="text-muted-foreground text-[12px]">{hint}</p>}
    </div>
  );
}

function Bars({ title, unit, points }: { title: string; unit: string; points: { label: string; value: number }[] }) {
  const max = Math.max(1, ...points.map((point) => point.value));
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[13.5px] font-medium">{title}</h3>
        <span className="text-muted-foreground text-[12px] tabular-nums">peak {max.toLocaleString()}</span>
      </div>
      <div className="flex h-28 items-end gap-[2px] border-b" role="img" aria-label={title}>
        {points.map((point) => (
          <div
            key={point.label}
            title={`${point.label}: ${point.value.toLocaleString()} ${unit}`}
            className="group flex h-full flex-1 items-end"
          >
            <div
              className="bg-primary/80 group-hover:bg-primary w-full rounded-t-[4px] transition-colors"
              style={{ height: `${(point.value / max) * 100}%`, minHeight: point.value > 0 ? 2 : 0 }}
            />
          </div>
        ))}
      </div>
      <div className="text-muted-foreground flex justify-between text-[11px] tabular-nums">
        <span>{points[0]?.label}</span>
        <span>{points.at(-1)?.label}</span>
      </div>
    </section>
  );
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
