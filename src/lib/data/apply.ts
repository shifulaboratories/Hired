import { db } from "@/lib/db";

/**
 * What stands between a wishlist card and a sent application.
 *
 * Apply mode's checklist, and get_application's `checklist` — one answer for
 * the screen and for an assistant, so "is this ready to send" never gets two
 * different replies. Every item is read from what is on file, never from a
 * box somebody ticked, so finishing a step anywhere ticks it here.
 *
 * Two items are REQUIRED (the posting, so the resume can be checked against it,
 * and the resume being sent). The rest are worth doing and say so, but a
 * person can apply without them, and `ready` only looks at the two.
 *
 * Each item names the tool that does it, so an assistant reading this can
 * offer the next move rather than describe it.
 *
 * userId first; the application read filters archived rows like every other.
 */

export type ApplyItem = {
  key: "posting" | "resume" | "tailored" | "letter" | "live" | "person";
  label: string;
  done: boolean;
  required: boolean;
  /** Why it matters, or what is on file, in one line. */
  detail: string;
  /** The tool that does it, for an assistant. */
  tool: string;
};

export type ApplyChecklist = {
  applicationId: string;
  stage: string;
  ready: boolean;
  items: ApplyItem[];
  /** The resume this application will go with, if one is linked. */
  resume: { id: string; name: string; tailored: boolean } | null;
  letters: { id: string; title: string; kind: string }[];
};

export async function applyChecklist(userId: string, applicationId: string): Promise<ApplyChecklist> {
  const application = await db.application.findFirst({
    where: { id: applicationId, userId, archivedAt: null },
    select: {
      id: true,
      stage: true,
      jobDescription: true,
      jobUrl: true,
      postingStatus: true,
      resume: { select: { id: true, name: true, baseResumeId: true } },
      letters: {
        select: { id: true, title: true, kind: true },
        orderBy: { updatedAt: "desc" },
      },
      _count: {
        select: {
          contacts: { where: { archivedAt: null } },
          referrals: true,
        },
      },
    },
  });
  if (!application) throw new Error(`No application with id ${applicationId}`);

  const posting = application.jobDescription.trim().length > 80;
  const resume = application.resume;
  const tailored = Boolean(resume?.baseResumeId);
  const coverLetters = application.letters.filter((letter) => letter.kind === "COVER_LETTER");
  const gone = application.postingStatus === "GONE";
  const people = application._count.contacts + application._count.referrals;

  const items: ApplyItem[] = [
    {
      key: "posting",
      label: "The posting is on file",
      done: posting,
      required: true,
      detail: posting
        ? "The full text is saved, so the resume can be checked against it."
        : "Paste the job's link or text so the resume can be checked against what it asks for.",
      tool: "capture_job_posting",
    },
    {
      key: "resume",
      label: "A resume is picked",
      done: Boolean(resume),
      required: true,
      detail: resume ? `Sending "${resume.name}".` : "Pick which resume goes with this one.",
      tool: "update_application",
    },
    {
      key: "tailored",
      label: "Tailored to this job",
      done: tailored,
      required: false,
      detail: tailored
        ? "A copy made for this posting, traceable back to its base."
        : "A copy rewritten for this posting from what is in Me, nothing invented.",
      tool: "tailor_resume_for_application",
    },
    {
      key: "letter",
      label: "Cover letter",
      done: coverLetters.length > 0,
      required: false,
      detail:
        coverLetters.length > 0
          ? `"${coverLetters[0].title || "Cover letter"}" is written.`
          : "Only if the form asks for one, or you want to say why this company.",
      tool: "write_letter",
    },
    {
      key: "live",
      label: "The posting is still up",
      done: Boolean(application.jobUrl) && !gone,
      required: false,
      detail: gone
        ? "The last check found the posting gone. Check before you spend time on it."
        : application.jobUrl
          ? "Not seen coming down."
          : "No link on file to check.",
      tool: "check_posting_live",
    },
    {
      key: "person",
      label: "Someone there knows",
      done: people > 0,
      required: false,
      detail:
        people > 0
          ? `${people} ${people === 1 ? "person" : "people"} on file for this one.`
          : "A referral or a note to someone there gets read; a cold application often does not.",
      tool: "record_referral",
    },
  ];

  return {
    applicationId: application.id,
    stage: application.stage,
    ready: items.filter((item) => item.required).every((item) => item.done),
    items,
    resume: resume ? { id: resume.id, name: resume.name, tailored } : null,
    letters: application.letters,
  };
}
