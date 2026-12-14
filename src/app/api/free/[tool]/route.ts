import { NextResponse } from "next/server";
import { allowFreeToolRequest, clientIp } from "@/lib/login-throttle";
import { FREE_TOOL_MAX_CHARS, checkResumeText, keywordReport } from "@/lib/free-tools";

/**
 * The free tools on hired.tools: POST /api/free/resume-check and
 * POST /api/free/keywords.
 *
 * The third public endpoint in the app, after the waitlist and the Stripe
 * webhook, and the only one that answers anybody. It reads no account and
 * writes nothing but a request count: the text in the body is checked and
 * dropped, never stored and never logged. That is why it can be open, and why
 * CORS is open too — any page may call it, and the counter in
 * src/lib/login-throttle.ts is what stops one page calling it all day.
 */
export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "86400",
  "Cache-Control": "no-store",
};

export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS });
}

function text(body: Record<string, unknown>, key: string): string {
  const value = body[key];
  return typeof value === "string" ? value : "";
}

export async function POST(request: Request, { params }: { params: Promise<{ tool: string }> }) {
  const { tool } = await params;
  if (tool !== "resume-check" && tool !== "keywords") {
    return NextResponse.json({ error: "No such tool." }, { status: 404, headers: CORS });
  }

  const raw = await request.text();
  if (raw.length > FREE_TOOL_MAX_CHARS * 2 + 1_000) {
    return NextResponse.json({ error: "That's longer than any resume or posting needs to be." }, { status: 413, headers: CORS });
  }
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Send JSON." }, { status: 400, headers: CORS });
  }

  if (!(await allowFreeToolRequest(clientIp(request.headers)))) {
    return NextResponse.json(
      { error: "That's a lot of checks in an hour. Try again later, or sign up and use it as much as you like." },
      { status: 429, headers: { ...CORS, "Retry-After": "3600" } },
    );
  }

  if (tool === "resume-check") {
    const resume = text(body, "resume").trim();
    if (resume.length < 80) {
      return NextResponse.json({ error: "Paste the whole resume as text." }, { status: 400, headers: CORS });
    }
    return NextResponse.json(checkResumeText(resume), { headers: CORS });
  }

  const posting = text(body, "posting").trim();
  const resume = text(body, "resume").trim();
  if (posting.length < 80 || resume.length < 80) {
    return NextResponse.json({ error: "Paste both the posting and your resume as text." }, { status: 400, headers: CORS });
  }
  return NextResponse.json(keywordReport(posting, resume), { headers: CORS });
}
