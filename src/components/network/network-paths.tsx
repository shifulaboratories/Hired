import Link from "next/link";
import { WaypointsIcon } from "lucide-react";
import { pathsInto } from "@/lib/data/network";
import { AddConnectionButton, ImportConnections } from "@/components/network/network-actions";
import { AskButton } from "@/components/career/career-actions";
import { cn } from "@/lib/utils";

const DOT: Record<string, string> = {
  warm: "bg-success",
  known: "bg-warning",
  cold: "bg-muted-foreground/40",
};

/**
 * "Who do I know there", for one company or application. A server component
 * that reads its own data, so a page mounts it with one line. Same read as
 * the who_do_i_know tool.
 */
export async function NetworkPaths({
  userId,
  companyId,
  applicationId,
  className,
}: {
  userId: string;
  companyId?: string;
  applicationId?: string;
  className?: string;
}) {
  const result = await pathsInto(userId, { companyId, applicationId }).catch(() => null);
  if (!result) return null;
  const { company, paths, total, connectionsImported } = result;

  return (
    <section className={cn("space-y-2", className)} aria-label="Who you know there">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-medium">
          <WaypointsIcon className="size-3.5" />
          Who you know at {company.name}
        </h3>
        {paths.length > 0 && (
          <AskButton
            label="Ask for a referral"
            say={
              applicationId
                ? `Help me ask for a referral for application ${applicationId}.`
                : `Help me ask somebody at ${company.name} for a referral.`
            }
          />
        )}
      </div>

      {paths.length === 0 ? (
        <div className="text-muted-foreground flex flex-wrap items-center gap-2 text-[12.5px]">
          <span>
            {connectionsImported
              ? "Nobody on file and none of your LinkedIn connections list this company."
              : "Nobody on file here yet. Load your LinkedIn connections to see who you might know."}
          </span>
          {!connectionsImported && <ImportConnections />}
        </div>
      ) : (
        <ul className="divide-border divide-y text-[12.5px]">
          {paths.map((path) => (
            <li key={path.contactId ?? path.connectionId} className="flex items-center gap-2 py-1.5">
              <span className={cn("size-2 shrink-0 rounded-full", DOT[path.warmth])} aria-label={path.warmth} />
              <span className="min-w-0 flex-1">
                {path.contactId ? (
                  <Link href={`/crm/contacts/${path.contactId}`} className="font-medium hover:underline">
                    {path.name}
                  </Link>
                ) : path.linkedin ? (
                  <a href={path.linkedin} target="_blank" rel="noreferrer" className="font-medium hover:underline">
                    {path.name}
                  </a>
                ) : (
                  <span className="font-medium">{path.name}</span>
                )}
                {path.title && <span className="text-muted-foreground"> · {path.title}</span>}
                <span className="text-faint block text-[11.5px]">{path.why}</span>
              </span>
              {path.connectionId && company.id && (
                <AddConnectionButton connectionId={path.connectionId} companyId={company.id} />
              )}
            </li>
          ))}
        </ul>
      )}
      {total > paths.length && (
        <p className="text-faint text-[11.5px]">
          The warmest {paths.length} of {total}. Ask your assistant who else.
        </p>
      )}
    </section>
  );
}
