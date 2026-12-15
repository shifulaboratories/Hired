import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { getSettings } from "@/lib/settings";
import { baseUrlFrom } from "@/lib/request-url";
import { checkAuthorizeRequest, issuerFor, redirectWith, type AuthorizeParams } from "@/lib/data/oauth";
import { AuthCard } from "@/components/login-form";
import { AuthShell, authViewport } from "@/components/auth-shell";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";
export const viewport = authViewport;
export const metadata = { title: "Connect an app", robots: { index: false } };

const FIELDS = [
  "response_type",
  "client_id",
  "redirect_uri",
  "state",
  "scope",
  "code_challenge",
  "code_challenge_method",
  "resource",
] as const;

/**
 * The consent screen of the MCP OAuth flow (src/lib/data/oauth.ts).
 *
 * Signed out, it sends the person to sign in and brings them back here with the
 * request intact. Signed in, it says which app is asking, where it will send
 * them back to — the host in plain sight, because a registration's name is
 * whatever the registrant typed and the redirect is the part that cannot lie —
 * and what the app will be able to do. The yes is a form POST to
 * /api/oauth/authorize, which checks the request all over again.
 */
export default async function AuthorizePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = await searchParams;
  const params: AuthorizeParams = {};
  for (const field of FIELDS) {
    const value = raw[field];
    if (typeof value === "string") params[field] = value;
  }

  const query = new URLSearchParams(params as Record<string, string>).toString();
  const user = await getCurrentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(`/oauth/authorize?${query}`)}`);
  if (user.mustChangePassword) redirect("/change-password");

  const settings = await getSettings();
  const baseUrl = (settings.publicUrl.trim() || baseUrlFrom(await headers())).replace(/\/+$/, "");
  const checked = await checkAuthorizeRequest(params, baseUrl);

  if (!checked.ok && checked.redirectable && checked.redirectUri) {
    redirect(
      redirectWith(checked.redirectUri, {
        error: checked.error,
        error_description: checked.message,
        state: checked.state ?? "",
        iss: issuerFor(baseUrl),
      }),
    );
  }

  if (!checked.ok) {
    return (
      <AuthShell>
        <AuthCard title="Can't connect this app" subtitle={settings.instanceName}>
          <p className="text-muted-foreground text-sm">{checked.message}</p>
          <Button asChild variant="outline" size="lg" className="mt-6 w-full">
            <a href="/">Go to Hired</a>
          </Button>
        </AuthCard>
      </AuthShell>
    );
  }

  const { client, redirectUri } = checked.request;
  const target = new URL(redirectUri);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(target.hostname);
  const destination = target.protocol === "https:" || target.protocol === "http:" ? target.host : target.protocol.replace(/:$/, "");
  const verifiedBy = client.metadataDocument ? new URL(client.clientId).host : null;

  return (
    <AuthShell>
      <AuthCard title={`Connect ${client.name}?`} subtitle={`to ${settings.instanceName} as ${user.email}`}>
        <div className="space-y-3 text-sm">
          <p>
            <span className="font-medium">{client.name}</span> wants to read and update your Hired: your
            career history, resumes, letters and applications.
          </p>
          <p className="text-muted-foreground">
            It starts on the everyday set of tools. You can widen or narrow that, or disconnect it, any time
            in Settings → Connections.
          </p>
          <div className="bg-muted/60 rounded-lg px-3 py-2 text-[13px]">
            <div>
              You&apos;ll be sent back to <span className="font-medium break-all">{destination}</span>
            </div>
            {verifiedBy && <div className="text-muted-foreground">Identified by {verifiedBy}</div>}
          </div>
          {loopback && (
            <p className="border-warning/40 bg-warning-tint text-warning rounded-lg border px-3 py-2 text-[13px]">
              This app runs on your own computer. Only continue if you just started connecting it yourself.
            </p>
          )}
        </div>
        <form method="post" action="/api/oauth/authorize" className="mt-6 grid grid-cols-2 gap-3">
          {FIELDS.map((field) =>
            params[field] !== undefined ? (
              <input key={field} type="hidden" name={field} value={params[field]} />
            ) : null,
          )}
          <Button type="submit" name="decision" value="deny" variant="outline" size="lg">
            Cancel
          </Button>
          <Button type="submit" name="decision" value="allow" size="lg">
            Allow
          </Button>
        </form>
      </AuthCard>
    </AuthShell>
  );
}
