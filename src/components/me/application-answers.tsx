import Link from "next/link";
import { listAnswers } from "@/lib/data/answers";
import { AnswerCopyList } from "@/components/me/answer-copy-list";
import { Rich } from "@/components/locale";
import { getT } from "@/lib/i18n-server";

/**
 * The answers bank beside an application, for apply mode: every saved answer
 * with a copy button, most used first, and a way to the Answers tab to add the
 * ones a form asks that the bank does not have yet. A server component, so the
 * page that mounts it passes only the person's id.
 */
export async function ApplicationAnswers({ userId }: { userId: string }) {
  const [{ answers }, t] = await Promise.all([listAnswers(userId, { limit: 200 }), getT()]);
  const rows = [...answers].sort((a, b) => b.uses - a.uses);
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground text-[13px]">
        <Rich
          text={t("me.answers.noneBeside")}
          slots={{
            link: (
              <Link href="/me?tab=answers" className="text-primary hover:underline">
                {t("me.answers.addYourself")}
              </Link>
            ),
          }}
        />
      </p>
    );
  }
  return (
    <div className="space-y-2">
      <AnswerCopyList rows={rows.map((row) => ({ id: row.id, question: row.question, answer: row.answer }))} />
      <Link href="/me?tab=answers" className="text-muted-foreground text-[12px] hover:underline">
        {t("me.answers.editYours")}
      </Link>
    </div>
  );
}
