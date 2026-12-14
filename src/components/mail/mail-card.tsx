import Link from "next/link";
import { MailIcon } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listMailToRead } from "@/lib/data/mail-sweep";
import { AskButton } from "@/components/career/career-actions";
import { DismissMailButton } from "@/components/mail/mail-actions";
import { relativeDay } from "@/lib/utils";
import { timeZoneOf } from "@/lib/data/me";

/**
 * Mail the sweep matched to the search and nobody has read, for Today.
 *
 * What a message MEANS — a rejection, an invite, an offer — is a reading, and
 * the reading belongs to the person's own assistant, so this instance pays for
 * no model. The button says "check my mail" to it (the inbox_review workflow),
 * which turns each thread into one-tap proposals in the review queue. Renders
 * nothing when the queue is empty.
 */
export async function MailCard({ userId }: { userId: string }) {
  const [{ rows, total }, zone] = await Promise.all([listMailToRead(userId, 5), timeZoneOf(userId)]);
  if (total === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center justify-between gap-2 text-[14px]">
          <span className="flex items-center gap-2">
            <MailIcon className="size-4" />
            {total === 1 ? "One email needs reading" : `${total} emails need reading`}
          </span>
          <AskButton label="Check my mail" say="Check my mail." />
        </CardTitle>
      </CardHeader>
      <CardContent className="text-[12.5px]">
        <ul className="divide-border divide-y">
          {rows.map((row) => (
            <li key={row.threadId} className="flex items-center gap-2 py-1.5">
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{row.subject || "(no subject)"}</span>
                <span className="text-faint block truncate text-[11.5px]">
                  {row.company ? `${row.company} · ` : ""}
                  {row.from} · {relativeDay(row.at, zone)}
                </span>
              </span>
              {row.applicationId && (
                <Link href={`/applications/${row.applicationId}`} className="text-primary text-[12px] hover:underline">
                  Job
                </Link>
              )}
              <DismissMailButton threadId={row.threadId} />
            </li>
          ))}
        </ul>
        <p className="text-faint mt-2 text-[11.5px]">
          Your assistant reads each one and suggests what to change. Nothing moves until you accept it.
        </p>
      </CardContent>
    </Card>
  );
}
