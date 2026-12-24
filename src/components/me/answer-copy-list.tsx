"use client";

import { useState } from "react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/components/locale";
import { copyText } from "@/lib/copy-text";

export function AnswerCopyList({ rows }: { rows: { id: string; question: string; answer: string }[] }) {
  const t = useT();
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <ul className="divide-y rounded-lg border">
      {rows.map((row) => (
        <li key={row.id} className="flex items-start gap-2 px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-[13px] font-medium">{row.question}</p>
            <p className="text-muted-foreground line-clamp-3 text-[12.5px] whitespace-pre-line">{row.answer}</p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t("me.answers.copyAnswer", { question: row.question })}
            onClick={async () => {
              await copyText(row.answer);
              setCopied(row.id);
              setTimeout(() => setCopied((current) => (current === row.id ? null : current)), 1500);
            }}
          >
            {copied === row.id ? <CheckIcon /> : <CopyIcon />}
          </Button>
        </li>
      ))}
    </ul>
  );
}
