"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * "g then a letter" goes somewhere, the way most keyboard-first web apps do
 * it. The second key has a little over a second to arrive.
 */
export const GO_TO: Record<string, { href: string; label: string }> = {
  t: { href: "/", label: "Today" },
  b: { href: "/applications", label: "the board" },
  l: { href: "/applications?view=list", label: "the board as a list" },
  m: { href: "/me", label: "Me" },
  r: { href: "/me?tab=resumes", label: "Resumes" },
  p: { href: "/crm/contacts", label: "Contacts" },
  c: { href: "/crm/companies", label: "Companies" },
  s: { href: "/settings", label: "Settings" },
};

/**
 * One keyboard, one implementation.
 *
 * Every list in this app is a column of links, so the cursor is real DOM
 * focus rather than a highlight class: j and k move focus, and Enter is then
 * the browser's own, which is why this needs no key handler of its own and
 * why a screen reader announces the row you are on. Anything that wants to
 * take part tags its primary link `data-nav-item`; nothing else changes.
 *
 * It stays out of the way while you are typing — inputs, textareas, selects,
 * anything contenteditable — and while a dialog is open, because a modal owns
 * the keyboard for as long as it is up.
 */
export function useKeyboardNav() {
  const [showHelp, setShowHelp] = useState(false);
  const router = useRouter();
  const pendingGo = useRef<number | null>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Chords belong to the browser and to ⌘K; this is single keys only.
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        target?.isContentEditable ||
        // A dialog, a sheet, a menu, a select or the palette owns the
        // keyboard while it is open. Radix's menu is role=menu and its select
        // is role=listbox — neither is a dialog, and neither is an input, so
        // a guard that only knew about dialogs let j and n fire into them.
        document.querySelector(
          "[role=dialog],[role=menu],[role=listbox],[cmdk-root],[data-radix-popper-content-wrapper]",
        )
      ) {
        return;
      }

      const items = Array.from(
        document.querySelectorAll<HTMLElement>("[data-nav-item]"),
      ).filter((item) => item.offsetParent !== null);

      const move = (direction: 1 | -1) => {
        if (items.length === 0) return;
        const current = items.indexOf(document.activeElement as HTMLElement);
        const next = current === -1 ? (direction === 1 ? 0 : items.length - 1) : current + direction;
        const clamped = Math.max(0, Math.min(items.length - 1, next));
        items[clamped]?.focus();
        items[clamped]?.scrollIntoView({ block: "nearest" });
      };

      if (pendingGo.current !== null) {
        window.clearTimeout(pendingGo.current);
        pendingGo.current = null;
        const go = GO_TO[event.key.toLowerCase()];
        if (go) {
          event.preventDefault();
          router.push(go.href);
          return;
        }
      }

      switch (event.key) {
        case "g":
          pendingGo.current = window.setTimeout(() => {
            pendingGo.current = null;
          }, 1200);
          break;
        case "j":
          event.preventDefault();
          move(1);
          break;
        case "k":
          event.preventDefault();
          move(-1);
          break;
        case "/": {
          const search = document.querySelector<HTMLInputElement>("[data-search-input]");
          if (!search) return;
          event.preventDefault();
          search.focus();
          search.select();
          break;
        }
        case "n": {
          const create = document.querySelector<HTMLElement>("[data-new-button]");
          if (!create) return;
          event.preventDefault();
          create.click();
          break;
        }
        case "?":
          event.preventDefault();
          setShowHelp(true);
          break;
        case "Escape":
          setShowHelp(false);
          break;
      }
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router]);

  return { showHelp, setShowHelp };
}

/** What the sheet lists. Kept beside the handler so the two cannot drift. */
export const SHORTCUTS: { keys: string; what: string }[] = [
  { keys: "⌘K", what: "Jump to anything, or act on an application" },
  { keys: "j / k", what: "Move down and up a list" },
  { keys: "Enter", what: "Open what you are on" },
  { keys: "/", what: "Search this screen" },
  { keys: "n", what: "Make a new one of whatever this screen holds" },
  ...Object.entries(GO_TO).map(([key, go]) => ({ keys: `g then ${key}`, what: `Go to ${go.label}` })),
  { keys: "?", what: "This list" },
];
