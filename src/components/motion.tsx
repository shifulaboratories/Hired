import { cn } from "@/lib/utils";

/**
 * Entrances, in CSS.
 *
 * These were framer-motion components: half a second each, a blur filter and a
 * 45ms stagger, so a grid of twenty resumes finished arriving about 1.4s after
 * it had already loaded — on every visit, not the first. That reads as a slow
 * app, and it shipped the animation library to every screen that wanted a fade.
 *
 * Now each is a plain element with a class: a short rise and fade (see `.enter`
 * and `.stagger` in globals.css), capped so the last item of a long list is in
 * place within about a quarter of a second, no filter, and no JavaScript —
 * these render on the server and need no "use client". The reduced-motion block
 * at the top of globals.css flattens them like everything else.
 *
 * The props are the ones the call sites use. `delay` is still in seconds, so a
 * page that staggers its sections by hand keeps its order; it is halved,
 * because the durations it was tuned against were twice as long.
 */
type DivProps = React.HTMLAttributes<HTMLDivElement>;

export function Stagger({ children, className, ...props }: DivProps) {
  return (
    <div className={cn("stagger", className)} {...props}>
      {children}
    </div>
  );
}

export function StaggerItem({ children, className, ...props }: DivProps) {
  return (
    <div className={className} {...props}>
      {children}
    </div>
  );
}

export function FadeIn({
  children,
  className,
  delay = 0,
  y = 6,
  style,
  ...props
}: DivProps & { delay?: number; y?: number }) {
  return (
    <div
      className={cn("enter", className)}
      style={
        {
          ...style,
          "--enter-delay": `${Math.min(delay, 0.3) * 500}ms`,
          "--enter-y": `${Math.min(y, 8)}px`,
        } as React.CSSProperties
      }
      {...props}
    >
      {children}
    </div>
  );
}

/** Card that lifts a touch under the cursor. */
export function Lift({ children, className, ...props }: DivProps) {
  return (
    <div className={cn("lift", className)} {...props}>
      {children}
    </div>
  );
}

/** Numbers that count up when they first appear. */
export { AnimatedNumber } from "./animated-number";
