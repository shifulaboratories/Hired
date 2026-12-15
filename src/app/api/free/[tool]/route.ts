import { NextResponse } from "next/server";
import { allowFreeToolRequest, clientIp } from "@/lib/login-throttle";
import {
  FREE_TOOL_MAX_CHARS,
  FREE_TOOL_MAX_PDF_BYTES,
  checkResumePdf,
  checkResumeText,
  keywordReport,
} from "@/lib/free-tools";

/**
 * The free tools on hired.tools: POST /api/free/resume-check,
 * POST /api/free/resume-pdf (the raw bytes of a PDF, not JSON) and
 * POST /api/free/keywords.
 *
 * The third public endpoint in the app, after the waitlist and the Stripe
 * webhook, and the only one that answers anybody. It reads no account and
 * writes nothing but a request count: the text or file in the body is checked
 * and dropped, never stored and never logged. That is why it can be open, and why
 * CORS is open too — any page may call it, and the counter in
 * src/lib/login-throttle.ts is what stops one page calling it all day.
 */
export const dynamic = "force-dynamic";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  // application/pdf is not a "simple" type, so a PDF upload preflights; this answers it.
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
  if (tool !== "resume-check" && tool !== "resume-pdf" && tool !== "keywords") {
    return NextResponse.json({ error: "No such tool." }, { status: 404, headers: CORS });
  }

  if (tool === "resume-pdf") return resumePdf(request);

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

  if (!(await allowFreeToolRequest(clientIp(request.headers)))) return tooBusy();

  if (tool === "resume-check") {
    const resume = text(body, "resume").trim();
    if (resume.length < 80) {
      return NextResponse.json({ error: "Choose your resume PDF, or paste the whole resume as text." }, { status: 400, headers: CORS });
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

const tooBusy = () =>
  NextResponse.json(
    { error: "That's a lot of checks in an hour. Try again later, or sign up and use it as much as you like." },
    { status: 429, headers: { ...CORS, "Retry-After": "3600" } },
  );

/**
 * A PDF, as bytes. Checked for size by the header and again by what arrived,
 * because the header is the sender's word; checked for being a PDF by its
 * first bytes, not its name. pdfjs reads it with eval off and no fonts loaded,
 * and anything past five pages is refused before a page is read.
 */
async function resumePdf(request: Request) {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > FREE_TOOL_MAX_PDF_BYTES) {
    return NextResponse.json({ error: "That PDF is bigger than any resume needs to be (3 MB at most)." }, { status: 413, headers: CORS });
  }
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > FREE_TOOL_MAX_PDF_BYTES) {
    return NextResponse.json({ error: "That PDF is bigger than any resume needs to be (3 MB at most)." }, { status: 413, headers: CORS });
  }
  if (bytes.length < 5 || new TextDecoder().decode(bytes.slice(0, 5)) !== "%PDF-") {
    return NextResponse.json({ error: "That isn't a PDF. Choose the PDF you send with applications." }, { status: 400, headers: CORS });
  }
  if (!(await allowFreeToolRequest(clientIp(request.headers)))) return tooBusy();
  try {
    return NextResponse.json(await checkResumePdf(bytes), { headers: CORS });
  } catch (error) {
    const message = error instanceof Error && /pages\. A resume checker/.test(error.message)
      ? error.message
      : "That PDF couldn't be opened. If it has a password, remove it and try again.";
    return NextResponse.json({ error: message }, { status: 400, headers: CORS });
  }
}
