"use client";

import { MotionConfig } from "framer-motion";

/**
 * The CSS in globals.css already flattens every animation for anyone whose
 * system asks for reduced motion, but framer-motion animates through inline
 * styles that rule cannot reach: the board's cards, the task list, the panels.
 * "user" makes every one of those honour the same setting — transforms and
 * layout moves are dropped, opacity still fades.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user">{children}</MotionConfig>;
}
