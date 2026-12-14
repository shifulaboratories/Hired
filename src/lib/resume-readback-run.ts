import { createEphemeralSession, destroySession, SESSION_COOKIE } from "@/lib/auth";
import { getResume } from "@/lib/data/resumes";
import { pdfRenderingAvailable, renderPdf, resumePdfKey } from "@/lib/pdf";
import { readPdfText } from "@/lib/pdf-text";
import { parseResumeText } from "@/lib/resume-parse";
import { readBack, type ReadbackReport } from "@/lib/resume-readback";

export type ReadbackResult =
  | ({ available: true; pages: number } & ReadbackReport)
  | { available: false; message: string };

/**
 * Render the resume exactly as export does, then read the PDF back.
 *
 * One function for check_resume_fit's `readback` and the editor's panel, so
 * the screen and an assistant can never disagree about what dropped. The
 * render shares export's cache key, so a read-back straight after an export
 * (or the other way round) renders once.
 *
 * userId first, as everywhere: the resume is looked up as theirs before a
 * browser is started, and the ephemeral session is theirs and dies with the
 * call.
 */
export async function resumeReadback(
  userId: string,
  id: string,
  baseUrl: string,
): Promise<ReadbackResult> {
  const resume = await getResume(userId, id);
  if (!resume) throw new Error(`No resume with id ${id}`);
  if (!pdfRenderingAvailable()) {
    return {
      available: false,
      message:
        "This instance has no headless browser, so it cannot render the PDF to read it back. Export from the print page and run the file through import's paste box to see what comes out.",
    };
  }

  const token = await createEphemeralSession(userId);
  let bytes: Buffer;
  let pages: number;
  try {
    ({ bytes, pages } = await renderPdf({
      url: `${baseUrl}/print/${id}`,
      cacheKey: resumePdfKey(userId, resume),
      sessionCookie: {
        name: SESSION_COOKIE,
        value: token,
        domain: new URL(baseUrl).hostname,
        secure: baseUrl.startsWith("https:"),
      },
    }));
  } finally {
    await destroySession(token);
  }

  const reading = await readPdfText(new Uint8Array(bytes));
  if (reading.kind !== "read") {
    return {
      available: true,
      pages,
      ...readBack(resume.doc, "", null, reading.kind === "columns" ? "columns" : "empty"),
    };
  }
  const parsed = parseResumeText(reading.text);
  return { available: true, pages, ...readBack(resume.doc, reading.text, parsed) };
}
