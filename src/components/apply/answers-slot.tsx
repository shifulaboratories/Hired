import { ApplicationAnswers } from "@/components/me/application-answers";

/**
 * Where the answers bank sits in apply mode: every saved answer, ready to copy
 * into the form, most used first. The browser extension fills the same answers
 * into the form itself; this is for the field it could not reach.
 */
export async function AnswersSlot({
  userId,
}: {
  userId: string;
  applicationId: string;
}) {
  return <ApplicationAnswers userId={userId} />;
}
