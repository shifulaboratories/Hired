import Link from "next/link";
import { digestSubscription } from "@/lib/data/digest";
import { readUnsubscribeToken } from "@/lib/email-links";
import { say } from "@/lib/email-templates";
import { getSettings } from "@/lib/settings";
import { AuthCard } from "@/components/login-form";
import { AuthShell, authViewport } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

export const viewport = authViewport;

export const metadata = { robots: { index: false, follow: false } };

/**
 * The page a digest's "Stop …" link opens. Signed out, on purpose: the person
 * reading the mail on a phone should not need a password to stop a mail.
 *
 * With /r/[slug] and /p/[slug], one of the app's unauthenticated pages, and
 * the narrowest: it shows a masked address and one button, and the button can
 * only switch one mail off (src/lib/email-links.ts says why that is safe).
 * Opening it changes nothing — mail scanners open every link — so stopping
 * takes the press.
 */
export default async function UnsubscribePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ done?: string }>;
}) {
  const [{ token }, { done }, settings] = await Promise.all([params, searchParams, getSettings()]);
  const target = readUnsubscribeToken(settings.emailLinkSecret, token);
  const subscription = target ? await digestSubscription(target.userId, target.kind) : null;

  const settingsButton = (
    <Button asChild variant="outline" className="w-full">
      <Link href="/settings?tab=account">{say("unsubscribe.settings")}</Link>
    </Button>
  );

  if (!target || !subscription) {
    return (
      <AuthShell>
        <AuthCard title={say("unsubscribe.invalidTitle")} subtitle={say("unsubscribe.invalid")}>
          {settingsButton}
        </AuthCard>
      </AuthShell>
    );
  }

  const values = { name: say(`digest.${target.kind}.name`), email: subscription.maskedEmail };

  if (done || !subscription.on) {
    return (
      <AuthShell>
        <AuthCard
          title={say("unsubscribe.doneTitle")}
          subtitle={say(done ? "unsubscribe.done" : "unsubscribe.alreadyOff", {
            ...values,
            // Sentence-initial when it leads the line.
            name: done ? values.name : capitalise(values.name),
          })}
        >
          {settingsButton}
        </AuthCard>
      </AuthShell>
    );
  }

  return (
    <AuthShell>
      <AuthCard title={capitalise(say("unsubscribe.title", values))} subtitle={say("unsubscribe.lead", values)}>
        <form method="post" action={`/api/unsubscribe/${encodeURIComponent(token)}`} className="space-y-2">
          <input type="hidden" name="from" value="page" />
          <Button type="submit" className="w-full">
            {say("unsubscribe.button")}
          </Button>
          {settingsButton}
        </form>
      </AuthCard>
    </AuthShell>
  );
}

function capitalise(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
