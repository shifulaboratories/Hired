import { requireUser } from "@/lib/auth";
import { resumeReadback } from "@/lib/resume-readback-run";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * The editor's ATS read-back. The same function check_resume_fit's `readback`
 * calls, so the panel and an assistant read the same report. A GET because it
 * writes nothing; no-store because the resume changes under it.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const url = new URL(request.url);
  try {
    const result = await resumeReadback(user.id, id, `${url.protocol}//${url.host}`);
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return Response.json(
      { available: false, message: error instanceof Error ? error.message : "Could not read it back." },
      { status: 500 },
    );
  }
}
