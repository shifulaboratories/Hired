import Link from "next/link";
import { MessageSquareTextIcon } from "lucide-react";

/**
 * Where the answers bank sits in apply mode.
 *
 * The bank (the questions forms ask — "why us", work authorization, salary
 * expectations — each traced to evidence in Me) is being built alongside apply
 * mode. Until it lands this says what goes here and how to get the same help
 * now; the answers work replaces this body with its own list, and apply mode
 * does not change.
 */
export async function AnswersSlot({
  userId: _userId,
  applicationId: _applicationId,
}: {
  userId: string;
  applicationId: string;
}) {
  return (
    <div className="text-muted-foreground flex items-start gap-3 text-[13px]">
      <MessageSquareTextIcon className="mt-0.5 size-4 shrink-0" />
      <p>
        Your saved answers to the questions forms ask will show here, ready to copy. Until then, ask
        your assistant: “draft my answer to ‘why this company’ from what is in Me”. It writes only
        from what you have done, and you can keep it in a{" "}
        <Link href="/me?tab=notes" className="underline underline-offset-2">
          note
        </Link>
        .
      </p>
    </div>
  );
}
