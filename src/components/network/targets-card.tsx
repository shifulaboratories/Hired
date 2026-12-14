import Link from "next/link";
import { WaypointsIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { pathsAcrossTargets } from "@/lib/data/network";
import { ImportConnections } from "@/components/network/network-actions";

/**
 * "You know someone at three of your targets", for Today. A self-contained
 * server component: renders nothing when no open application has a way in
 * and connections were already imported, so it never nags. Same read as
 * who_do_i_know with no arguments.
 */
export async function TargetsCard({ userId }: { userId: string }) {
  const result = await pathsAcrossTargets(userId);
  if (result.lookedAt === 0) return null;
  if (result.companies.length === 0 && result.connectionsImported) return null;

  const top = result.companies.slice(0, 5);
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-[14px]">
          <WaypointsIcon className="size-4" />
          {top.length === 0
            ? "Who do you know there?"
            : `You know someone at ${result.companies.length} of ${result.lookedAt} companies you are applying to`}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-[13px]">
        {top.length === 0 ? (
          <p className="text-muted-foreground">
            Referrals are what get people hired. Load the connections file from your LinkedIn export and
            this shows who you know at each company on your board. Nobody is added to People until you say so.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {top.map((row) => (
              <li key={row.companyId} className="flex items-baseline justify-between gap-2">
                <Link href={`/crm/companies/${row.companyId}`} className="font-medium hover:underline">
                  {row.name}
                </Link>
                <span className="text-muted-foreground text-[12px]">
                  {row.best ? `${row.best.name}${row.best.kind === "connection" ? " (LinkedIn)" : ""}` : ""}
                  {row.warm + row.known + row.cold > 1 ? ` and ${row.warm + row.known + row.cold - 1} more` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
        {!result.connectionsImported && <ImportConnections />}
      </CardContent>
    </Card>
  );
}
