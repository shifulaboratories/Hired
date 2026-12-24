"use client";

import { useState } from "react";
import { CheckIcon, MessageSquareQuoteIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { copyText } from "@/lib/copy-text";

/**
 * Sentences to say to a connected assistant, where somebody is stuck.
 *
 * The What to say guide in the manual has these, and a beginner never opens
 * the manual: they open an empty screen and wonder what goes in it. A tap
 * copies the sentence so it can be pasted into Claude or ChatGPT as it is.
 * Plain words on purpose, the way a person would type them, because the tool
 * descriptions route on what people actually say.
 */
export function AskAssistant({ say, className }: { say: string[]; className?: string }) {
  const [copied, setCopied] = useState<number | null>(null);
  if (say.length === 0) return null;

  const copy = async (index: number) => {
    try {
      await copyText(say[index]);
      setCopied(index);
      window.setTimeout(() => setCopied((current) => (current === index ? null : current)), 1600);
    } catch {
      // No clipboard (an insecure origin, a locked-down browser): the
      // sentence is on screen to copy by hand.
    }
  };

  return (
    <div className={cn("mt-5 w-full max-w-md", className)}>
      <p className="text-faint mb-2 flex items-center justify-center gap-1.5 text-[11.5px]">
        <MessageSquareQuoteIcon className="size-3" />
        Or say this to your assistant. Tap to copy.
      </p>
      <div className="flex flex-wrap justify-center gap-1.5">
        {say.map((sentence, index) => (
          <button
            key={sentence}
            type="button"
            onClick={() => copy(index)}
            className="bg-inset text-muted-foreground hover:text-foreground hover:bg-accent focus-visible:ring-ring/25 flex items-center gap-1 rounded-full px-2.5 py-1 text-left text-[12px] transition-colors focus-visible:ring-2 focus-visible:outline-none"
            aria-label={`Copy: ${sentence}`}
          >
            {copied === index && <CheckIcon className="text-success size-3" />}
            &ldquo;{sentence}&rdquo;
          </button>
        ))}
      </div>
    </div>
  );
}
