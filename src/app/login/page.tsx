import { redirect } from "next/navigation";
import {
  SIGNED_IN_COOKIE,
  getCurrentUser,
  instanceNeedsSetup,
  signedInHintDomain,
} from "@/lib/auth";
import { getSettings, googleIsConfigured } from "@/lib/settings";
import { instanceOwnerContact } from "@/lib/data/users";
import { isGoogleRefusal, refusalMessage, safeNext } from "@/lib/google";
import { LoginForm } from "@/components/login-form";
import { AuthShell, authViewport } from "@/components/auth-shell";
import { headers } from "next/headers";
import { LocaleProvider } from "@/components/locale";
import { resolveLocale } from "@/lib/i18n";

export const dynamic = "force-dynamic";

/** The door is light; the bar above it has to be told. */
export const viewport = authViewport;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string }>;
}) {
  if (await instanceNeedsSetup()) redirect("/setup");
  // Where to go after signing in: an app's consent screen, mostly. Only ever a
  // path on this instance (safeNext), never somewhere a link chose.
  const next = safeNext((await searchParams).next);
  if (await getCurrentUser()) redirect(next);
  // The hint domain is whatever the landing page reads to decide you are signed
  // in. There is no session here, so the form's job on arrival is to take it
  // back off.
  const [settings, params, hintDomain, owner, requestHeaders] = await Promise.all([
    getSettings(),
    searchParams,
    signedInHintDomain(),
    // There is no self-serve reset here, so "ask an admin" is the whole
    // recovery path — and it was said to somebody who cannot get in to find
    // out who that is.
    instanceOwnerContact(),
    headers(),
  ]);
  // Nobody is signed in yet, so the browser's own languages decide.
  const locale = resolveLocale(null, requestHeaders.get("accept-language"));

  return (
    <LocaleProvider locale={locale}>
      <AuthShell>
        <LoginForm
          instanceName={settings.instanceName}
          googleReady={googleIsConfigured(settings)}
          openSignup={googleIsConfigured(settings) && settings.googleAllowSignup}
          allowedDomains={settings.googleAllowedDomains}
          notice={noticeFor(params.error, settings.googleAllowedDomains)}
          signedInHint={hintDomain ? { cookie: SIGNED_IN_COOKIE, domain: hintDomain } : null}
          owner={owner}
          next={next === "/" ? undefined : next}
        />
      </AuthShell>
    </LocaleProvider>
  );
}

/**
 * A refusal reaches this page as a code in the URL, and is only ever rendered
 * by looking the code up. Anything unrecognised is dropped rather than shown —
 * `?error=` is reachable by anyone with a link, and a sign-in page that will
 * print a stranger's sentence in a warning box is a phishing page with extra
 * steps.
 *
 * The one interpolated value, the allowed-domain list, is read from this
 * instance's own settings here rather than carried in the URL, so there is no
 * path from a query string into the rendered sentence at all.
 */
function noticeFor(error: string | undefined, allowedDomains: string) {
  if (!error) return undefined;
  if (error === "google_off") return "Google sign-in is not set up here.";
  if (!isGoogleRefusal(error)) return undefined;
  return refusalMessage(error, allowedDomains);
}
