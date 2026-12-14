"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { clearAssistantKeyAction, setAssistantKeyAction } from "@/server/actions-career";

export function AssistantKeyForm({ initial }: { initial: { set: boolean; hint: string; model: string } }) {
  const [state, setState] = useState(initial);
  const [key, setKey] = useState("");
  const [model, setModel] = useState(initial.model);
  const [pending, start] = useTransition();
  const router = useRouter();

  const save = () =>
    start(async () => {
      const result = await setAssistantKeyAction(key, model);
      if (!result.ok) {
        toast.error(result.reason);
        return;
      }
      setState({ set: true, hint: result.view.hint, model: result.view.model });
      setKey("");
      toast.success("Saved. The assistant now runs on your key.");
      router.refresh();
    });

  const remove = () =>
    start(async () => {
      await clearAssistantKeyAction();
      setState({ set: false, hint: "", model: "" });
      setModel("");
      toast.success("Removed.");
      router.refresh();
    });

  return (
    <div className="space-y-2">
      {state.set && (
        <p className="text-[12.5px]">
          A key ending <span className="font-mono">{state.hint}</span> is saved
          {state.model ? `, using ${state.model}` : ""}.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Input
          type="password"
          autoComplete="off"
          value={key}
          onChange={(event) => setKey(event.target.value)}
          placeholder={state.set ? "Replace it with another sk-ant- key" : "sk-ant-…"}
          className="min-w-64 flex-1"
          aria-label="Anthropic API key"
        />
        <Input
          value={model}
          onChange={(event) => setModel(event.target.value)}
          placeholder="Model (optional)"
          className="w-48"
          aria-label="Model"
        />
        <Button size="sm" onClick={save} disabled={pending || !key.trim()}>
          Save
        </Button>
        {state.set && (
          <Button size="sm" variant="ghost" onClick={remove} disabled={pending}>
            Remove
          </Button>
        )}
      </div>
      <p className="text-faint text-[11.5px]">
        Get one at console.anthropic.com. Leave the model empty to use the instance&apos;s choice.
      </p>
    </div>
  );
}
