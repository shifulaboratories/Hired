"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  clearSemanticSearchAction,
  reindexSemanticSearchAction,
  setSemanticSearchAction,
} from "@/server/actions-platform";

export type SemanticPanelView = {
  set: boolean;
  baseUrl: string;
  model: string;
  hint: string;
  passages: number;
  pending: number;
  indexedAt: string | null;
  lastError: string;
};

/**
 * Search by meaning, on the person's own embeddings key. Off by default; the
 * words-only search_me is good and costs nothing. See data/semantic.ts.
 */
export function SemanticSearchPanel({ initial }: { initial: SemanticPanelView }) {
  const [view, setView] = useState(initial);
  const [baseUrl, setBaseUrl] = useState(initial.baseUrl);
  const [model, setModel] = useState(initial.model);
  const [key, setKey] = useState("");
  const [pending, start] = useTransition();

  const adopt = (next: { set: boolean; baseUrl: string; model: string; hint: string; passages: number; pending: number; indexedAt: Date | null; lastError: string }) =>
    setView({ ...next, indexedAt: next.indexedAt ? new Date(next.indexedAt).toISOString() : null });

  const save = () =>
    start(async () => {
      const result = await setSemanticSearchAction({ baseUrl, apiKey: key, model });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      adopt(result.value);
      setKey("");
      toast.success(`On. ${result.value.passages} passages indexed${result.value.pending ? `, ${result.value.pending} to go` : ""}.`);
    });

  const reindex = () =>
    start(async () => {
      const result = await reindexSemanticSearchAction();
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      adopt(result.value);
      toast.success(`${result.value.passages} passages indexed.`);
    });

  const turnOff = () =>
    start(async () => {
      const result = await clearSemanticSearchAction();
      if (result.ok) adopt(result.value);
      toast.success("Off. Search is words-only again, and the index is deleted.");
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-[15px]">Search by meaning</CardTitle>
        <p className="text-muted-foreground text-[12.5px]">
          Search finds your material by its words. With an embeddings key it also finds it by meaning, so
          &ldquo;grew revenue&rdquo; turns up the role where you wrote &ldquo;doubled ARR&rdquo;. Any
          OpenAI-compatible endpoint works: OpenAI, Voyage, Mistral, or your own Ollama. Your Me is sent to
          that provider to be indexed, and the key is stored for your account only, never shown again and
          never readable by a tool.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {view.set && (
          <div className="text-[12.5px]">
            <p>
              On, using <span className="font-mono">{view.model}</span>
              {view.hint ? (
                <>
                  {" "}with a key ending <span className="font-mono">{view.hint}</span>
                </>
              ) : null}
              . {view.passages} passages indexed{view.pending ? `, ${view.pending} waiting for the next search` : ""}.
            </p>
            {view.lastError && <p className="text-destructive mt-1">Last error: {view.lastError}</p>}
          </div>
        )}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_12rem]">
          <Input
            value={baseUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder="https://api.openai.com/v1"
            aria-label="Embeddings endpoint"
          />
          <Input value={model} onChange={(event) => setModel(event.target.value)} placeholder="text-embedding-3-small" aria-label="Model" />
          <Input
            type="password"
            autoComplete="off"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            placeholder={view.set ? "Leave empty to keep the saved key" : "API key (empty for a local Ollama)"}
            aria-label="API key"
            className="sm:col-span-2"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={save} disabled={pending}>
            {view.set ? "Save" : "Turn on"}
          </Button>
          {view.set && (
            <>
              <Button size="sm" variant="outline" onClick={reindex} disabled={pending}>
                Index now
              </Button>
              <Button size="sm" variant="ghost" onClick={turnOff} disabled={pending}>
                Turn off
              </Button>
            </>
          )}
        </div>
        <p className="text-faint text-[11.5px]">
          Saving checks the endpoint with one call, then indexes everything. After that, each search
          indexes only what changed.
        </p>
      </CardContent>
    </Card>
  );
}
