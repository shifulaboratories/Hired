import { userByExtensionToken, extensionProfile, postingStatus } from "@/lib/data/extension";
import { matchQuestions, recordAnswerUse } from "@/lib/data/answers";
import { createApplicationIfNew } from "@/lib/data/pipeline";
import { loadPosting } from "@/lib/posting";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * The browser extension's one address.
 *
 *   POST /api/extension/<key>   { "action": "...", ... }
 *
 * hello    who this key belongs to, so the options page can say it works
 * profile  the contact lines a form asks for (src/lib/data/extension.ts)
 * status   { url, company } -> on the board already? who do I know there
 *          (contacts and LinkedIn connections, warmest first)?
 * match    { questions: [...] } -> the answer the bank would fill for each
 * used     { ids: [...] } -> those answers were filled
 * capture  { url, company?, roleTitle?, description?, location? } -> wishlist
 *
 * One route with an action rather than six, because the key is the whole
 * credential and every action resolves it the same way; the list above is the
 * whole surface, and anything not on it is a 400.
 *
 * CORS is open (`*`) on purpose and is safe for the same reason the MCP route's
 * is: no cookie or ambient credential authorises anything here. The key in the
 * path is the credential, and a page that does not have it gets a 404.
 *
 * `capture` takes the employer and title the extension read off the page when
 * it has them, and only fetches the posting itself when it does not. LinkedIn,
 * Indeed and Workday mostly refuse a server's fetch; the person's own browser
 * has already loaded the page.
 */
export async function OPTIONS() {
  return new Response(null, { status: 204, headers: cors() });
}

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const caller = await userByExtensionToken(token, request.headers.get("user-agent") ?? "");
  if (!caller) return reply({ ok: false, message: "Not found" }, 404);
  if (caller.limited) {
    return reply({ ok: false, message: "This key has made a lot of requests in the last hour. Try again shortly." }, 429);
  }
  const userId = caller.user.id;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") return reply({ ok: false, message: "Send a JSON body with an action." }, 400);
  const str = (key: string) => (typeof body[key] === "string" ? (body[key] as string).trim() : "");
  const list = (key: string) =>
    Array.isArray(body[key]) ? (body[key] as unknown[]).filter((v): v is string => typeof v === "string") : [];

  try {
    switch (body.action) {
      case "hello": {
        const settings = await getSettings();
        return reply({ ok: true, name: caller.user.name || caller.user.email, instance: settings.instanceName });
      }
      case "profile":
        return reply({ ok: true, profile: await extensionProfile(userId) });
      case "status": {
        const status = await postingStatus(userId, { url: str("url"), company: str("company") });
        const base = await baseOf(request);
        const href = (id: string) => `${base}/applications/${id}`;
        return reply({
          ok: true,
          posting: status.posting.map((row) => ({ ...row, href: href(row.id) })),
          company: status.company.map((row) => ({ ...row, href: href(row.id) })),
          people: status.people.map((row) => ({
            ...row,
            href: row.contactId ? `${base}/crm/contacts/${row.contactId}` : row.linkedin || "",
          })),
          peopleTotal: status.peopleTotal,
        });
      }
      case "match":
        return reply({ ok: true, matches: await matchQuestions(userId, list("questions")) });
      case "used":
        return reply({ ok: true, ...(await recordAnswerUse(userId, list("ids"))) });
      case "capture":
        return reply(await capture(userId, request, str));
      default:
        return reply({ ok: false, message: "Unknown action." }, 400);
    }
  } catch (error) {
    return reply({ ok: false, message: error instanceof Error ? error.message : "That did not work." }, 400);
  }
}

async function capture(userId: string, request: Request, str: (key: string) => string) {
  const url = str("url");
  if (!url) return { ok: false, message: "No posting URL came through." };
  let company = str("company").slice(0, 200);
  let roleTitle = str("roleTitle").slice(0, 300);
  let jobDescription = str("description").slice(0, 60_000);
  let location = str("location").slice(0, 200);
  let workMode = "";
  let salaryRange = "";
  let source = "";
  let companyWebsite = "";
  if (!company || !roleTitle) {
    // loadPosting runs the outbound guard on every hop, as it does for the
    // capture link; only the gaps are taken from it.
    const parsed = await loadPosting(url);
    company ||= parsed.company ?? "";
    roleTitle ||= parsed.roleTitle ?? "";
    jobDescription ||= parsed.jobDescription ?? "";
    location ||= parsed.location ?? "";
    workMode = parsed.workMode ?? "";
    salaryRange = parsed.salaryRange ?? "";
    source = parsed.source ?? "";
    companyWebsite = parsed.companyWebsite ?? "";
  }
  if (!company || !roleTitle) {
    return { ok: false, message: "That page didn't name the employer or the role in a readable way. Nothing was saved." };
  }
  const result = await createApplicationIfNew(userId, {
    company,
    companyWebsite: companyWebsite || undefined,
    roleTitle,
    stage: "WISHLIST",
    jobUrl: url,
    jobDescription,
    location,
    workMode,
    salaryRange,
    sources: source ? [source] : [],
  });
  const id = result.created ? result.application.id : result.existingId;
  return {
    ok: true,
    created: result.created,
    company: result.created ? result.application.company.name : result.company,
    roleTitle: result.created ? result.application.roleTitle : result.roleTitle,
    message: result.created ? "Added to your wishlist" : "Already on your board",
    href: `${await baseOf(request)}/applications/${id}`,
  };
}

async function baseOf(request: Request) {
  const settings = await getSettings();
  return settings.publicUrl.trim().replace(/\/+$/, "") || new URL(request.url).origin;
}

function cors(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
  };
}

function reply(result: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(result), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...cors() },
  });
}
