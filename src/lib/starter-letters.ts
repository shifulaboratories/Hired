/**
 * Three short examples for someone who has never written one of these.
 *
 * prep_letter and the letter tools lean on letters a person has already
 * written, so their own voice carries over. A beginner has none, and an empty
 * panel with "ask Claude" is not much help to somebody who has not connected
 * an assistant yet. These are skeletons, not finished letters: every fact is a
 * [bracketed] blank for the person to fill, so nothing here can put words in
 * their mouth or a claim on their record. The panel shows them only while the
 * person has no letters of their own.
 */
import type { LetterKind } from "@prisma/client";

export type StarterLetter = {
  key: string;
  kind: LetterKind;
  title: string;
  /** When to send it, in one line. */
  when: string;
  body: string;
};

export const STARTER_LETTERS: StarterLetter[] = [
  {
    key: "follow-up",
    kind: "OUTREACH",
    title: "Follow-up after applying",
    when: "About a week after you apply and have heard nothing.",
    body: [
      "Hi [name],",
      "",
      "I applied for the [role] role on [date] and wanted to check it reached the right person. [One sentence on the part of the job you are most excited about, and why you fit it.]",
      "",
      "Happy to send anything else that would help. Thanks for your time.",
      "",
      "[Your name]",
    ].join("\n"),
  },
  {
    key: "thank-you",
    kind: "THANK_YOU",
    title: "Thank-you after an interview",
    when: "The same day as the interview, or the next morning.",
    body: [
      "Hi [name],",
      "",
      "Thanks for the conversation [today / yesterday] about the [role] role. I enjoyed hearing about [something specific they said].",
      "",
      "[One sentence linking that to something you have actually done.] I'm keen on the role and happy to answer anything else.",
      "",
      "[Your name]",
    ].join("\n"),
  },
  {
    key: "referral-ask",
    kind: "REFERRAL_ASK",
    title: "Asking for a referral",
    when: "To someone you know at the company, before you apply.",
    body: [
      "Hi [name],",
      "",
      "I hope [something current for them]. I'm applying for the [role] role at [company] and wondered if you'd be comfortable referring me, or telling me who the hiring manager is.",
      "",
      "Here's the posting: [link]. In short, I [one line on the most relevant thing you've done]. No pressure at all if it's awkward.",
      "",
      "Thanks,",
      "[Your name]",
    ].join("\n"),
  },
];
