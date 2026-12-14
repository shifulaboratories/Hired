import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getApplication } from "@/lib/data/pipeline";
import { applyChecklist } from "@/lib/data/apply";
import { getResume, listResumeNames } from "@/lib/data/resumes";
import { db } from "@/lib/db";
import { ApplyWorkspace } from "@/components/apply/apply-workspace";
import { AnswersSlot } from "@/components/apply/answers-slot";

export const dynamic = "force-dynamic";

/**
 * Apply mode: one screen for the twenty minutes it takes to send an application.
 *
 * The posting on the left, the resume or letter you are sending on the right,
 * the answers the form will ask for underneath, and the checklist that says
 * what is still missing. It ends in one move: "I've sent it" moves the card to
 * Applied, which stamps the date and sets the first follow-up, exactly as a
 * drag on the board does.
 *
 * Everything here reads through functions the tools also call: the checklist
 * is get_application's `checklist`, the move is move_application_stage. An
 * assistant can run the same flow with no browser open.
 */
export default async function ApplyPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const application = await getApplication(user.id, id);
  if (!application) notFound();

  const [checklist, resumes] = await Promise.all([
    applyChecklist(user.id, id),
    listResumeNames(user.id),
  ]);
  const resume = checklist.resume ? await getResume(user.id, checklist.resume.id) : null;
  // Bodies of this application's letters, for reading and copying into a form.
  // Scoped by userId and by the application already proven theirs above.
  const letters = await db.letter.findMany({
    where: { userId: user.id, applicationId: id },
    orderBy: { updatedAt: "desc" },
    select: { id: true, title: true, kind: true, body: true },
  });

  return (
    <ApplyWorkspace
      application={{
        id: application.id,
        roleTitle: application.roleTitle,
        company: application.company.name,
        stage: application.stage,
        jobUrl: application.jobUrl,
        jobDescription: application.jobDescription,
        location: application.location,
        salaryRange: application.salaryRange,
        appliedAt: application.appliedAt?.toISOString() ?? null,
      }}
      checklist={checklist}
      resumes={resumes.map((row) => ({ id: row.id, name: row.name }))}
      resume={
        resume
          ? {
              id: resume.id,
              name: resume.name,
              doc: resume.doc,
              settings: {
                template: resume.template,
                accent: resume.accent,
                fontFamily: resume.fontFamily,
                fontSize: resume.fontSize,
                lineHeight: resume.lineHeight,
                pageMargin: resume.pageMargin,
                photo: resume.photo,
              },
            }
          : null
      }
      letters={letters}
      answers={<AnswersSlot userId={user.id} applicationId={id} />}
    />
  );
}
