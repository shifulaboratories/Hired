/**
 * A soft change of screen.
 *
 * Next remounts a template on every navigation between pages, so the screen
 * you arrive at fades in over 160ms instead of snapping. Opacity only: a
 * movement here would fight the page's own entrances and the skeletons.
 *
 * Not React's ViewTransition, which would give a true crossfade: in Next 15
 * that flag swaps the whole app onto experimental React, and a fade is not
 * worth running a self-hoster's instance on an unreleased runtime.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="screen-in">{children}</div>;
}
