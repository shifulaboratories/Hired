import { unsubscribeDigest } from "@/lib/data/digest";
import { readUnsubscribeToken } from "@/lib/email-links";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Where a digest's unsubscribe link is acted on. Two callers, one rule:
 *
 * - A mail client's own Unsubscribe button (RFC 8058). It POSTs
 *   `List-Unsubscribe=One-Click` here with no cookies, and wants a 2xx.
 * - The page at /unsubscribe/<token>, whose button posts a form here and wants
 *   to be sent back to say it worked.
 *
 * No GET: link scanners in corporate mail follow every link in a message, and
 * one that unsubscribed on GET would unsubscribe everybody behind one. The
 * token is the whole authority (email-links.ts) and it can only switch a mail
 * off. A bad token records nothing, for the same reason the digest sweep
 * address does not: an unauthenticated route must not be a way to write rows.
 */
export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const settings = await getSettings();
  const target = readUnsubscribeToken(settings.emailLinkSecret, token);

  const form = await request.formData().catch(() => null);
  const fromPage = form?.get("from") === "page";

  if (!target) {
    return fromPage
      ? redirect(`/unsubscribe/${encodeURIComponent(token)}`)
      : new Response("Not found", { status: 404 });
  }

  await unsubscribeDigest(target.userId, target.kind);

  return fromPage
    ? redirect(`/unsubscribe/${encodeURIComponent(token)}?done=1`)
    : new Response("Unsubscribed", { status: 200, headers: { "Content-Type": "text/plain" } });
}

/**
 * 303, so the browser follows with a GET to the page rather than re-posting.
 * A relative Location on purpose: behind Railway's proxy request.url carries
 * the internal host, and every browser resolves a relative one against the
 * address it actually posted to.
 */
function redirect(path: string) {
  return new Response(null, { status: 303, headers: { Location: path } });
}
