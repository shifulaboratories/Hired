"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, CopyIcon, LoaderCircleIcon, WebhookIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { createWebhookAction, deleteWebhookAction, testWebhookAction, updateWebhookAction } from "@/server/actions-platform";
import { copyText } from "@/lib/copy-text";

export type WebhookProps = {
  id: string;
  url: string;
  events: string[];
  description: string;
  active: boolean;
  failures: number;
  lastDeliveryAt: string | null;
  lastStatus: number | null;
  lastError: string;
};

/**
 * The REST API and webhooks, for people wiring Hired into something else. The
 * API needs nothing here — a connection token is its credential — so this
 * panel only says where it is. Webhooks are managed here and by
 * list_webhooks and set_webhook.
 */
export function WebhooksPanel({ webhooks, baseUrl, manualUrl }: { webhooks: WebhookProps[]; baseUrl: string; manualUrl: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [url, setUrl] = useState("");
  const [secret, setSecret] = useState("");
  const [copied, setCopied] = useState(false);

  const create = () =>
    start(async () => {
      const result = await createWebhookAction({ url, events: [], description: "" });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setSecret(result.value.secret);
      setUrl("");
      router.refresh();
    });

  const act = (run: () => Promise<{ ok: boolean; error?: string; value?: unknown }>, success?: string) =>
    start(async () => {
      const result = await run();
      if (!result.ok) toast.error(result.error ?? "That did not work.");
      else if (success) toast.success(success);
      router.refresh();
    });

  return (
    <section className="space-y-3 rounded-xl border px-4 py-3.5">
      <div className="flex items-center gap-2">
        <WebhookIcon className="text-muted-foreground size-4" />
        <p className="text-[13.5px] font-medium">API and webhooks</p>
      </div>
      <p className="text-muted-foreground text-[13px]">
        Every tool is also a plain HTTP endpoint at <code className="text-[12px]">{baseUrl}/api/v1</code>,
        authenticated with a connection's token as a bearer header. Webhooks POST a signed event to
        your address when an application is added or moves, a contact or company is added, a task
        is done, an interview is booked or an offer comes in.{" "}
        <a className="underline underline-offset-2" href={manualUrl} target="_blank" rel="noreferrer">
          How both work
        </a>
        .
      </p>
      <div className="flex gap-2">
        <Input
          value={url}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://hooks.zapier.com/…"
          aria-label="Webhook URL"
          className="h-8 text-[13px]"
        />
        <Button variant="outline" size="sm" disabled={pending || !url.trim()} onClick={create}>
          {pending && <LoaderCircleIcon className="animate-spin" />}
          Add webhook
        </Button>
      </div>
      {secret && (
        <div className="space-y-1 rounded-lg border border-dashed px-3 py-2">
          <p className="text-[12.5px]">
            Its signing secret, shown this once. Paste it into the receiving side to check the
            X-Hired-Signature header.
          </p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate text-[12px]">{secret}</code>
            <Button
              variant="ghost"
              size="xs"
              onClick={async () => {
                await copyText(secret);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              {copied ? <CheckIcon /> : <CopyIcon />} Copy
            </Button>
          </div>
        </div>
      )}
      {webhooks.map((hook) => (
        <div key={hook.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2">
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px]">{hook.url}</p>
            <p className="text-faint text-[12px]">
              {hook.events.length ? hook.events.join(", ") : "Every event"}
              {" · "}
              {!hook.active && hook.failures > 0
                ? `Switched off after ${hook.failures} failed deliveries`
                : hook.lastDeliveryAt
                  ? hook.lastError
                    ? `Last delivery failed: ${hook.lastError}`
                    : `Last delivered ${new Date(hook.lastDeliveryAt).toLocaleString()}`
                  : "Nothing sent yet"}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <Switch
              aria-label={`Deliver to ${hook.url}`}
              checked={hook.active}
              onCheckedChange={(value) => act(() => updateWebhookAction(hook.id, { active: value }))}
            />
            <Button
              variant="ghost"
              size="xs"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await testWebhookAction(hook.id);
                  if (!result.ok) toast.error(result.error);
                  else if (result.value.ok) toast.success(`Delivered, answered ${result.value.status}`);
                  else toast.error(result.value.error);
                  router.refresh();
                })
              }
            >
              Test
            </Button>
            <Button
              variant="ghost"
              size="xs"
              className="text-muted-foreground hover:text-destructive"
              disabled={pending}
              onClick={() => act(() => deleteWebhookAction(hook.id), "Deleted")}
            >
              Delete
            </Button>
          </div>
        </div>
      ))}
    </section>
  );
}
