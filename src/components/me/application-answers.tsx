import Link from "next/link";
import { listAnswers } from "@/lib/data/answers";
import { AnswerCopyList } from "@/components/me/answer-copy-list";

/**
 * The answers bank beside an application, for apply mode: every saved answer
 * with a copy button, most used first, and a way to the Answers tab to add the
 * ones a form asks that the bank does not have yet. A server component, so the
 * page that mounts it passes only the person's id.
 */
export async function ApplicationAnswers({ userId }: { userId: string }) {
  const { answers } = await listAnswers(userId, { limit: 200 });
  const rows = [...answers].sort((a, b) => b.uses - a.uses);
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground text-[13px]">
        No saved answers yet. Ask your assistant to build your answers bank, or{" "}
        <Link href="/me?tab=answers" className="text-primary hover:underline">
          add one yourself
        </Link>
        . The browser extension fills forms from them.
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <AnswerCopyList rows={rows.map((row) => ({ id: row.id, question: row.question, answer: row.answer }))} />
      <Link href="/me?tab=answers" className="text-muted-foreground text-[12px] hover:underline">
        Edit your answers
      </Link>
    </div>
  );
}
