"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { MessageSquareTextIcon, PlusIcon, SearchIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState } from "@/components/page-header";
import { SaveIndicator } from "@/components/save-indicator";
import { useAutosave } from "@/hooks/use-autosave";
import { useT } from "@/components/locale";
import type { MessageKey } from "@/lib/i18n";
import { createAnswerAction, deleteAnswerAction, updateAnswerAction } from "@/server/actions";

export type AnswerRow = {
  id: string;
  question: string;
  aliases: string[];
  answer: string;
  evidence: { kind: string; id: string; quote: string }[];
  uses: number;
  lastUsedAt: string | null;
};

const KIND_LABEL: Record<string, MessageKey> = {
  role: "me.answers.kindRole",
  highlight: "me.answers.kindHighlight",
  note: "me.answers.kindNote",
  project: "me.answers.kindProject",
  profile: "me.tab.profile",
  stated: "me.answers.kindStated",
};

/**
 * The answers bank, editable by hand.
 *
 * Most answers arrive from a conversation ("save what I just told you about my
 * visa"), with their evidence cited by the assistant. This is where you read
 * them back, fix the wording, and add one yourself — which is recorded as
 * resting on your own word.
 */
export function AnswersPanel({ answers }: { answers: AnswerRow[] }) {
  const t = useT();
  const [pending, startTransition] = useTransition();
  const [removed, setRemoved] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState({ question: "", answer: "" });
  const [adding, setAdding] = useState(false);

  const add = () => {
    if (!draft.question.trim() || !draft.answer.trim()) {
      toast.error(t("me.answers.needBoth"));
      return;
    }
    startTransition(async () => {
      try {
        await createAnswerAction(draft);
        setDraft({ question: "", answer: "" });
        setAdding(false);
        toast.success(t("me.answers.saved"));
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("me.couldNotSave"));
      }
    });
  };

  const kept = answers.filter((row) => !removed.has(row.id));
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? kept.filter((row) =>
        `${row.question}\n${row.aliases.join("\n")}\n${row.answer}`.toLowerCase().includes(needle),
      )
    : kept;

  const form = (
    <Card>
      <CardContent className="space-y-2 pt-5">
        <Input
          value={draft.question}
          onChange={(event) => setDraft({ ...draft, question: event.target.value })}
          placeholder={t("me.answers.questionPlaceholder")}
          aria-label={t("me.answers.question")}
          autoFocus
        />
        <Textarea
          value={draft.answer}
          onChange={(event) => setDraft({ ...draft, answer: event.target.value })}
          placeholder={t("me.answers.answerPlaceholder")}
          aria-label={t("me.answers.answer")}
          className="min-h-20"
        />
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setAdding(false)} disabled={pending}>
            {t("common.cancel")}
          </Button>
          <Button size="sm" onClick={add} disabled={pending}>
            {t("me.answers.save")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted-foreground min-w-0 flex-1 text-sm">
          {t("me.answers.intro")}
        </p>
        <div className="flex items-center gap-2">
          {kept.length > 6 && (
            <div className="relative">
              <SearchIcon className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2" />
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("me.answers.find")}
                aria-label={t("me.answers.find")}
                className="h-9 w-44 pl-8 md:h-8"
              />
            </div>
          )}
          {kept.length > 0 && !adding && (
            <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
              <PlusIcon /> {t("me.answers.new")}
            </Button>
          )}
        </div>
      </div>

      {adding && form}

      {kept.length === 0 && !adding ? (
        <EmptyState
          icon={MessageSquareTextIcon}
          title={t("me.answers.emptyTitle")}
          description={t("me.answers.emptyBody")}
          action={
            <Button onClick={() => setAdding(true)}>
              <PlusIcon /> {t("me.answers.new")}
            </Button>
          }
        />
      ) : kept.length > 0 && visible.length === 0 ? (
        <p className="text-muted-foreground py-8 text-center text-sm">
          {t("me.nothingMatches", { query: query.trim() })}
        </p>
      ) : (
        <div className="columns-1 gap-4 md:columns-2 [&>*]:mb-4 [&>*]:break-inside-avoid">
          <AnimatePresence initial={false}>
            {visible.map((row) => (
              <AnswerCard
                key={row.id}
                row={row}
                onRemoved={() => setRemoved((prev) => new Set(prev).add(row.id))}
              />
            ))}
          </AnimatePresence>
        </div>
      )}
    </div>
  );
}

function AnswerCard({ row, onRemoved }: { row: AnswerRow; onRemoved: () => void }) {
  const t = useT();
  const [values, setValues] = useState({
    question: row.question,
    answer: row.answer,
    aliases: row.aliases.join("\n"),
  });
  const { state, push } = useAutosave<typeof values>((next) =>
    updateAnswerAction(row.id, {
      question: next.question,
      answer: next.answer,
      aliases: next.aliases.split("\n").map((line) => line.trim()).filter(Boolean),
    }),
  );
  const set = (patch: Partial<typeof values>) => {
    const next = { ...values, ...patch };
    setValues(next);
    if (next.question.trim() && next.answer.trim()) push(next);
  };

  return (
    <motion.div layout exit={{ opacity: 0, scale: 0.96 }} transition={{ duration: 0.2 }}>
      <Card className="group">
        <CardContent className="space-y-2 pt-5">
          <div className="flex items-start gap-1">
            <Input
              value={values.question}
              onChange={(event) => set({ question: event.target.value })}
              className="h-auto border-0 bg-transparent px-0 py-0 text-[15px] font-semibold shadow-none focus-visible:ring-0 inline-edit"
              aria-label={t("me.answers.question")}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground hover:text-destructive shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
              onClick={() => {
                onRemoved();
                void deleteAnswerAction(row.id);
              }}
              aria-label={t("me.answers.delete")}
            >
              <Trash2Icon />
            </Button>
          </div>
          <Textarea
            value={values.answer}
            onChange={(event) => set({ answer: event.target.value })}
            className="min-h-16 resize-none border-0 bg-transparent px-0 shadow-none focus-visible:ring-0 inline-edit"
            aria-label={t("me.answers.answer")}
          />
          <details className="text-[12px]">
            <summary className="text-muted-foreground cursor-pointer select-none">
              {row.aliases.length === 0 ? t("me.answers.aliasesNone") : t.n("me.answers.aliases", row.aliases.length)}
            </summary>
            <Textarea
              value={values.aliases}
              onChange={(event) => set({ aliases: event.target.value })}
              placeholder={t("me.answers.aliasesPlaceholder")}
              aria-label={t("me.answers.aliasesLabel")}
              className="mt-1.5 min-h-14 text-[12.5px]"
            />
          </details>
          <ul className="space-y-1 border-t pt-2">
            {row.evidence.map((ref, index) => (
              <li key={index} className="text-muted-foreground text-[12px] leading-snug">
                <span className="text-foreground font-medium">{ref.kind in KIND_LABEL ? t(KIND_LABEL[ref.kind]) : ref.kind}</span>
                {ref.kind === "role" && ref.id ? (
                  <>
                    {" "}
                    <Link href={`/me/${ref.id}`} className="hover:underline">
                      {t("me.answers.openRef")}
                    </Link>
                  </>
                ) : null}
                {ref.quote ? <> · &ldquo;{ref.quote}&rdquo;</> : null}
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-2">
            <p className="text-faint text-[11.5px]">
              {row.uses === 0 ? t("me.answers.notFilled") : t.n("me.answers.filled", row.uses)}
            </p>
            <SaveIndicator state={state} />
          </div>
        </CardContent>
      </Card>
    </motion.div>
  );
}
