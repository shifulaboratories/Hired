/**
 * The words this app uses that a first-time job seeker may not know, each in
 * one or two plain sentences. Shown by <Term> wherever the word first appears
 * on a screen, and nowhere else: a glossary on every mention is noise.
 */
export const GLOSSARY = {
  ats: {
    term: "ATS",
    meaning:
      "Applicant tracking system: the software an employer uses to receive and sort applications. Greenhouse, Lever and Ashby are common ones. Hired is the same idea, from your side.",
  },
  referral: {
    term: "Referral",
    meaning:
      "Someone who works at the company putting your name forward. It is the single biggest boost to getting an interview, so it is worth asking.",
  },
  highlight: {
    term: "Highlight",
    meaning:
      "One finished, resume-ready line about a job, like \"Cut onboarding from 9 days to 3\". Resumes are built from highlights.",
  },
  background: {
    term: "Background",
    meaning:
      "Everything you remember about a job, in any order and any shape. It is raw material: nothing here goes on a resume until it becomes a highlight.",
  },
  stage: {
    term: "Stage",
    meaning:
      "Where a job is: Wishlist (not sent yet), Applied, Interviewing, Offer, or closed as Accepted or Lost. Moving a card is how you say what happened.",
  },
  chase: {
    term: "Chase",
    meaning:
      "A follow-up that has come due: a nudge to the recruiter, a check-in after an interview. The dates set themselves when a job changes stage.",
  },
  ghosted: {
    term: "Ghosted",
    meaning:
      "When a company stops replying without saying no. It is common and it is not about you. Closing those jobs keeps the board honest.",
  },
  tailored: {
    term: "Tailored resume",
    meaning:
      "A copy of a base resume adjusted for one posting, using that posting's words for things you really did. Hired keeps track of what changed.",
  },
  wishlist: {
    term: "Wishlist",
    meaning: "Jobs you want to apply to but have not sent anything for yet.",
  },
} as const;

export type GlossaryKey = keyof typeof GLOSSARY;
