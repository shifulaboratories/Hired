import { randomBytes } from "node:crypto";
import { db } from "@/lib/db";
import { emailIsConfigured, getSettings, SETTING_KEYS, type InstanceSettings } from "@/lib/settings";
import { recordSystemEvent } from "@/lib/data/system";
import { unsubscribeToken, type UnsubscribeKind } from "@/lib/email-links";

// The templates and their copy are pure and live in email-templates.ts, so the
// rules test and the preview route can render them without a database. These
// re-exports keep every existing `from "@/lib/email"` import working.
export {
  EMAIL_TEMPLATES,
  digestEmail,
  inviteEmail,
  nudgeEmail,
  renderEmailTemplate,
  testEmail,
  waitlistNoticeEmail,
  winsEmail,
  type EmailTemplateKey,
  type RenderedEmail,
} from "@/lib/email-templates";

/**
 * Resend over its REST API. No SDK: it is one POST, and skipping the package
 * keeps the deploy smaller and the dependency surface smaller.
 */

const RESEND_ENDPOINT = "https://api.resend.com/emails";

export type SendResult = { ok: true; id: string } | { ok: false; error: string };

export async function sendEmail(input: {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Extra headers, passed through to Resend. The digests' List-Unsubscribe pair. */
  headers?: Record<string, string>;
  settings?: InstanceSettings;
}): Promise<SendResult> {
  const settings = input.settings ?? (await getSettings());

  if (!emailIsConfigured(settings)) {
    return {
      ok: false,
      error: "Email is not configured. Add a Resend API key and a from address in Admin → Email.",
    };
  }

  const from = settings.resendFromName
    ? `${settings.resendFromName} <${settings.resendFromEmail}>`
    : settings.resendFromEmail;

  try {
    const response = await fetch(RESEND_ENDPOINT, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${settings.resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [input.to],
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...(input.headers && Object.keys(input.headers).length > 0 ? { headers: input.headers } : {}),
      }),
      signal: AbortSignal.timeout(15000),
    });

    const body = (await response.json().catch(() => ({}))) as {
      id?: string;
      message?: string;
      name?: string;
    };

    if (!response.ok) {
      // Resend puts the useful part in `message`; fall back to the status.
      const error = body.message || `Resend returned ${response.status}`;
      await recordSystemEvent({ source: "email.send", message: error, userEmail: input.to });
      return { ok: false, error };
    }
    await recordSystemEvent({
      level: "INFO",
      source: "email.send",
      message: input.subject,
      userEmail: input.to,
    });
    return { ok: true, id: body.id ?? "" };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await recordSystemEvent({ source: "email.send", message, userEmail: input.to });
    return { ok: false, error: message };
  }
}

// ---------------------------------------------------------------------------
// The ways out of a digest
// ---------------------------------------------------------------------------

/**
 * The instance's link secret, minted on first use. createMany with
 * skipDuplicates rather than upsert, as with the push keys: two digests going
 * out at once on a fresh instance must agree on ONE secret, or the first
 * person's link would be signed with a value that no longer exists.
 */
export async function emailLinkSecret(settings?: InstanceSettings): Promise<string> {
  const known = settings?.emailLinkSecret ?? (await getSettings()).emailLinkSecret;
  if (known) return known;
  await db.setting.createMany({
    data: [{ key: SETTING_KEYS.emailLinkSecret, value: randomBytes(32).toString("base64url") }],
    skipDuplicates: true,
  });
  const row = await db.setting.findUnique({ where: { key: SETTING_KEYS.emailLinkSecret } });
  return row?.value ?? "";
}

/**
 * The footer links for one person's digest: stop this one, and change what
 * you get. Empty without a public URL — a link to "localhost" in somebody's
 * inbox is worse than the sentence that says where the switch is.
 */
export async function digestLinks(
  userId: string,
  kind: UnsubscribeKind,
  settings: InstanceSettings,
): Promise<{ unsubscribe?: string; oneClick?: string; preferences?: string }> {
  const base = (settings.publicUrl || "").replace(/\/$/, "");
  if (!base) return {};
  const secret = await emailLinkSecret(settings);
  const token = secret ? unsubscribeToken(secret, userId, kind) : "";
  return {
    preferences: `${base}/settings?tab=account`,
    ...(token
      ? { unsubscribe: `${base}/unsubscribe/${token}`, oneClick: `${base}/api/unsubscribe/${token}` }
      : {}),
  };
}
