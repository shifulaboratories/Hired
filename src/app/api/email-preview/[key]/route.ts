import { currentUserForApi, isAdmin } from "@/lib/auth";
import { EMAIL_TEMPLATES, renderEmailTemplate } from "@/lib/email-templates";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Any email this app sends, rendered in the browser with sample material —
 * the look-without-sending half of `admin_send_test_email`. Admins only, and
 * it 404s for everyone else rather than saying it exists.
 *
 *   /api/email-preview/digest              the HTML part
 *   /api/email-preview/digest?format=text  the plain-text part
 *   /api/email-preview/digest?theme=dark   the HTML part, forced dark, for
 *                                          checking the dark rules in a
 *                                          browser whose OS is in light mode
 *
 * Samples only: nothing here mints a token or reads anybody's data.
 */
export async function GET(request: Request, { params }: { params: Promise<{ key: string }> }) {
  const user = await currentUserForApi();
  if (!user || !isAdmin(user)) return new Response("Not found", { status: 404 });

  const { key } = await params;
  if (!EMAIL_TEMPLATES.some((template) => template.key === key)) {
    return new Response(`No such email. Try: ${EMAIL_TEMPLATES.map((t) => t.key).join(", ")}`, {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const url = new URL(request.url);
  const message = renderEmailTemplate(key, await getSettings());
  const headers = {
    "Cache-Control": "no-store",
    // The sample HTML is ours, but it is still a whole document served from
    // the app's origin: no scripts, nothing fetched.
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
  };

  if (url.searchParams.get("format") === "text") {
    return new Response(`Subject: ${message.subject}\n\n${message.text}\n`, {
      headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const html =
    url.searchParams.get("theme") === "dark"
      ? message.html.replace(
          /@media \(prefers-color-scheme: dark\) \{([\s\S]*?)\n {2}\}/,
          (_whole, rules: string) => rules,
        )
      : message.html;
  return new Response(html, { headers: { ...headers, "Content-Type": "text/html; charset=utf-8" } });
}
