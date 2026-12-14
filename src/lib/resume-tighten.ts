/**
 * One-page fitting: the next notch tighter, and where tightening stops.
 *
 * The fit panel already ranks what to CUT. Most two-page resumes that spill by
 * a few lines do not need a cut, they need the page set a notch tighter, and
 * people do that by fiddling three sliders until it fits. This is that
 * fiddling, in a fixed order a typesetter would use: the margin goes first
 * (nobody reads it), then the leading, then the type size, and each has a
 * floor below which a page stops being comfortable to read. When every floor
 * is reached and it still spills, the answer is a cut, and the panel says so.
 *
 * PURE and client-safe: the editor applies one step, its own measure re-runs,
 * and it asks again until the page count is one or this returns null. Pinned
 * in tools/rules.test.mjs.
 */
export type PageStyle = { fontSize: number; lineHeight: number; pageMargin: number };

/** Below these a page reads cramped. The Design popover still allows less, by hand. */
export const TIGHTEST: PageStyle = { fontSize: 9, lineHeight: 1.1, pageMargin: 32 };

const round = (value: number, places: number) => Number(value.toFixed(places));

export function nextTighterStyle(style: PageStyle): PageStyle | null {
  if (style.pageMargin > 40) return { ...style, pageMargin: Math.max(40, style.pageMargin - 8) };
  if (style.lineHeight > 1.15) return { ...style, lineHeight: round(Math.max(1.15, style.lineHeight - 0.05), 2) };
  if (style.pageMargin > TIGHTEST.pageMargin)
    return { ...style, pageMargin: Math.max(TIGHTEST.pageMargin, style.pageMargin - 4) };
  if (style.fontSize > 10) return { ...style, fontSize: round(Math.max(10, style.fontSize - 0.5), 1) };
  if (style.lineHeight > TIGHTEST.lineHeight)
    return { ...style, lineHeight: round(Math.max(TIGHTEST.lineHeight, style.lineHeight - 0.05), 2) };
  if (style.fontSize > TIGHTEST.fontSize)
    return { ...style, fontSize: round(Math.max(TIGHTEST.fontSize, style.fontSize - 0.5), 1) };
  return null;
}
