/**
 * Quiet notes on Today when the search passes a point worth noticing: the
 * first application out, the tenth, the first interview, the first offer.
 *
 * Quiet on purpose. One line, no confetti, no exclamation marks, and only the
 * latest one reached: a list of every milestone is a scoreboard, and a search
 * that is going slowly does not need one. Each note says something true about
 * where the person is and, where it helps, what the next useful move is. None
 * of them compares the person with anybody else, because nothing here knows
 * what anybody else's search looked like.
 *
 * Pure: counts in, the note out. Dismissing one is a display preference kept
 * in the browser (the key is the milestone's id), so it gets no tool.
 */

export type MilestoneCounts = {
  /** Live applications that went out (an applied date, or a stage past the wishlist). */
  applied: number;
  /** Interview rounds held or scheduled, cancelled ones not counted. */
  interviews: number;
  /** Applications with at least one offer on record. */
  offers: number;
  /** Whether one has been accepted. */
  accepted: boolean;
};

export type Milestone = { id: string; text: string };

const APPLIED_STEPS = [100, 50, 25, 10];

/** The furthest milestone reached, or null before the first application. */
export function latestMilestone(counts: MilestoneCounts): Milestone | null {
  if (counts.accepted) {
    return {
      id: "accepted",
      text: "You accepted an offer. Career mode keeps the record going from here, so the next search starts full.",
    };
  }
  if (counts.offers > 0) {
    return counts.offers === 1
      ? { id: "offer-1", text: "Your first offer is on record. Before you answer, ask your assistant for an offer briefing: it puts the offer next to what you were after." }
      : { id: `offer-${counts.offers}`, text: `${counts.offers} offers on record. Compare them side by side before you answer either.` };
  }
  for (const step of APPLIED_STEPS) {
    if (counts.applied >= step && counts.interviews === 0) {
      return {
        id: `applied-${step}`,
        text: `${step} applications out and no interview yet. That is worth a look at which resume went where: ask your assistant how each resume has done.`,
      };
    }
  }
  if (counts.interviews > 0) {
    return counts.interviews === 1
      ? { id: "interview-1", text: "Your first interview is on the board. Log the questions afterwards; they come round again." }
      : counts.interviews >= 10
        ? { id: "interview-10", text: "Ten interview rounds so far. If you have been logging the questions, there is enough to practise from." }
        : null;
  }
  for (const step of APPLIED_STEPS) {
    if (counts.applied >= step) {
      return { id: `applied-${step}`, text: `${step} applications out.` };
    }
  }
  if (counts.applied >= 1) {
    return {
      id: "applied-1",
      text: "Your first application is out. Hired will bring it back here when it is time to follow up.",
    };
  }
  return null;
}
