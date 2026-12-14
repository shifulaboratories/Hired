"use client";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { GLOSSARY, type GlossaryKey } from "@/lib/glossary";
import { cn } from "@/lib/utils";

/**
 * A word from the glossary, underlined with dots, that explains itself when
 * tapped. A popover rather than a tooltip: a tooltip never opens on a phone,
 * and a phone is where a beginner is most likely to meet the word.
 */
export function Term({
  word,
  children,
  className,
}: {
  word: GlossaryKey;
  children?: React.ReactNode;
  className?: string;
}) {
  const entry = GLOSSARY[word];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "decoration-muted-foreground/60 cursor-help underline decoration-dotted underline-offset-[3px] hover:decoration-current",
            className,
          )}
          aria-label={`What "${entry.term}" means`}
        >
          {children ?? entry.term}
        </button>
      </PopoverTrigger>
      <PopoverContent side="top" className="w-72 p-3 text-[12.5px] leading-snug">
        <p className="mb-1 font-medium">{entry.term}</p>
        <p className="text-muted-foreground">{entry.meaning}</p>
      </PopoverContent>
    </Popover>
  );
}
