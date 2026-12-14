/**
 * One suggested next move after a write, returned beside the result.
 *
 * The idea list's M3: every client becomes a guide without the tool count
 * changing. An assistant that has just filed a job is told, in one line, the
 * move a person would usually make next and the exact call that makes it — so
 * a beginner is offered "start a tailored resume?" instead of being left to
 * think of it.
 *
 * Rules every hint here keeps:
 * - ONE step, never a menu. Beginner mode tells a client to offer it as a
 *   question the person can say yes to.
 * - Only after a write that succeeded, and only where the next step is not
 *   already obvious. A read never gets one: the person asked a question and
 *   the answer is the result.
 * - Names a tool and its id argument, because a hint a client cannot act on
 *   without another lookup is a hint it ignores.
 * - It is a suggestion to OFFER. Nothing here may tell a client to do
 *   something without asking — that would turn a hint into an instruction
 *   hidden in a tool result, which is the exact shape of a prompt injection.
 *
 * Pure: no database, no imports from the data layer. Driven off the tool name,
 * its arguments and what it returned.
 */

type Json = Record<string, unknown>;

const obj = (value: unknown): Json | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Json) : null;

const str = (value: unknown): string | undefined => (typeof value === "string" && value ? value : undefined);

/** The id of the record a write made or touched, wherever the result keeps it. */
function idIn(result: unknown, ...paths: string[][]): string | undefined {
  for (const path of paths) {
    let at: unknown = result;
    for (const key of path) at = obj(at)?.[key];
    const found = str(at);
    if (found) return found;
  }
  return undefined;
}

type Hint = (args: Json, result: unknown) => string | null;

const HINTS: Record<string, Hint> = {
  capture_job_posting: (_args, result) => {
    const id = idIn(result, ["application", "id"], ["id"]);
    if (!id) return null;
    return `Offer to apply: apply_to_this with application_id ${id} tailors the resume, writes the letter and sets the chase.`;
  },
  create_application: (_args, result) => {
    if (obj(result)?.alreadyCreated) return null;
    const id = idIn(result, ["id"]);
    if (!id) return null;
    return `Offer to start a tailored resume for it: tailor_resume_for_application with applicationId ${id}.`;
  },
  move_application_stage: (args) => {
    if (args.dry_run === true) return null;
    const id = str(args.id);
    switch (args.stage) {
      case "APPLIED":
        return id
          ? `A follow-up date is set. When they chase it, log_follow_up with applicationId ${id}.`
          : null;
      case "INTERVIEWING":
        return id
          ? `Offer to put the round on the record: schedule_interview with application_id ${id}, then prep_interview before it.`
          : null;
      case "OFFER":
        return id
          ? `Offer to record the numbers: record_offer with application_id ${id}, then negotiate_offer to work out the answer.`
          : null;
      default:
        return null;
    }
  },
  tailor_resume_for_application: (_args, result) => {
    const id = idIn(result, ["resume", "id"], ["id"]);
    return id
      ? `Rewrite each line in unbacked from Me, then update_resume with id ${id} and the whole document; trace_resume_evidence before it goes out.`
      : null;
  },
  create_resume: (_args, result) => {
    const id = idIn(result, ["id"], ["resume", "id"]);
    return id ? `export_resume_pdf with id ${id} shows the real page count.` : null;
  },
  create_letter: (_args, result) => {
    const id = idIn(result, ["id"], ["letter", "id"]);
    return id ? `When it has actually gone out, update_letter with id ${id} and sent_at.` : null;
  },
  schedule_interview: (args) => {
    const id = str(args.application_id);
    return id ? `Before the day, prep_interview with application_id ${id}; mock_interview to practise.` : null;
  },
  record_interview_outcome: (_args, result) => {
    const app = idIn(result, ["applicationId"], ["interview", "applicationId"], ["application", "id"]);
    return app
      ? `Offer a thank-you note: write_letter with kind THANK_YOU and application_id ${app}.`
      : `Offer a thank-you note: write_letter with kind THANK_YOU.`;
  },
  record_offer: (args) => {
    const id = str(args.application_id);
    return id ? `Offer to work out the answer: negotiate_offer with application_id ${id}.` : null;
  },
  create_contact: (_args, result) => {
    if (obj(result)?.alreadyCreated) return null;
    const id = idIn(result, ["id"]);
    return id
      ? `When they talk, log_activity with contactId ${id}; to be reminded to ping them, update_contact with nextFollowUpAt.`
      : null;
  },
  create_role: (_args, result) => {
    const id = idIn(result, ["id"], ["role", "id"]);
    return id
      ? `As more comes back to them, append_role_background with id ${id}; mine_role_background turns it into resume bullets.`
      : null;
  },
  import_resume: (args) => {
    if (args.dry_run === true) return null;
    return `Offer to put a job on the board and apply: apply_to_this with a link to a posting they like.`;
  },
};

/** The hint for one successful call, or null. Never throws. */
export function nextStepFor(name: string, args: Json, result: unknown): string | null {
  const hint = HINTS[name];
  if (!hint) return null;
  try {
    return hint(args, result);
  } catch {
    return null;
  }
}

/** Every tool that can carry a hint. Checked against the tool array at load. */
export const HINTED_TOOLS = Object.keys(HINTS);
