/**
 * How much there is to write from, for one role on Me.
 *
 * Not a grade of the job and not a grade of the person: a count of the
 * material a resume or a letter can draw on, and the one thing that would add
 * the most. Every item is something only the person can supply, which is why
 * the next step is phrased as a question to them and never as something an
 * assistant should fill in. Pure, so rules.test.mjs pins it; the caller hands
 * over the evidence part of the background (resumeEvidence), because rules,
 * caveats and open questions are not material.
 */

export type RoleMaterial = {
  startDate: string;
  endDate: string;
  isCurrent: boolean;
  startUnconfirmed: boolean;
  endUnconfirmed: boolean;
  summary: string;
  /** resumeEvidence(background): what a document may draw on. */
  evidence: string;
  highlightCount: number;
};

export type RoleCompleteness = {
  /** 0 to 100. */
  score: number;
  /** The single most useful thing to add, as a sentence. Empty at 100. */
  next: string;
};

/** Characters of evidence that make a background worth mining, and a rich one. */
export const BACKGROUND_SOME = 300;
export const BACKGROUND_RICH = 1500;

/** A figure: a percentage, money, a multiple, or a number of something. */
const FIGURE = /\d+(?:[.,]\d+)?\s*(?:%|x\b|k\b|m\b|percent|people|engineers|customers|users|hours|days|weeks|months)|[$£€]\s?\d/i;

export function roleCompleteness(role: RoleMaterial): RoleCompleteness {
  const evidence = role.evidence.trim();
  const checks: { points: number; met: boolean; next: string }[] = [
    {
      points: 15,
      met: role.startDate.trim() !== "" && (role.isCurrent || role.endDate.trim() !== ""),
      next: "Add when it started and ended.",
    },
    {
      points: 25,
      met: evidence.length >= BACKGROUND_SOME,
      next: "Write down what you did there, in your own words. A few paragraphs is plenty to start.",
    },
    {
      points: 15,
      met: FIGURE.test(evidence),
      next: "Add a number: a team size, a budget, a percentage, a before and after.",
    },
    {
      points: 15,
      met: role.highlightCount > 0,
      next: "Turn the best of it into a highlight you can reuse on every resume.",
    },
    {
      points: 10,
      met: role.summary.trim() !== "",
      next: "Add a line on the scope: what you were responsible for.",
    },
    {
      points: 10,
      met: evidence.length >= BACKGROUND_RICH,
      next: "Keep going on the background: projects, people you worked with, what went wrong and what you learned.",
    },
    {
      points: 10,
      met: !role.startUnconfirmed && !role.endUnconfirmed,
      next: "Confirm the months. One of them is a guess, so documents print the year only.",
    },
  ];
  const score = checks.reduce((sum, check) => sum + (check.met ? check.points : 0), 0);
  return { score, next: checks.find((check) => !check.met)?.next ?? "" };
}
