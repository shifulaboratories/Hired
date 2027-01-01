"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowUpRightIcon,
  CalendarIcon,
  CheckIcon,
  CircleAlertIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  LoaderCircleIcon,
  MailIcon,
  PlusIcon,
  RefreshCwIcon,
  Trash2Icon,
  TriangleAlertIcon,
  ZapIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ClientMark, ClientTile } from "@/components/client-mark";
import {
  AccountSheet,
  ImapSheet,
  featureWords,
  markFor,
  type AccountView,
} from "@/components/settings/accounts";
import { QrCode } from "@/components/qr-code";
import { cn } from "@/lib/utils";
import { MCP_CLIENTS, clientName, clientsById, setupFor } from "@/lib/mcp/clients";
import type { McpScope } from "@prisma/client";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SCOPES, scopeBlurb, scopeLabel } from "@/lib/mcp/scopes";
import {
  createConnectionAction,
  deleteConnectionAction,
  mintCaptureLinkAction,
  renameConnectionAction,
  revokeCaptureLinkAction,
  mintExtensionKeyAction,
  revokeExtensionKeyAction,
  rotateConnectionAction,
  setConnectionScopeAction,
  setMailSweepAction,
  testConnectionAction,
} from "@/server/actions";
import { copyText } from "@/lib/copy-text";

/**
 * Everything wired to this workspace, as a grid of tiles.
 *
 * Two directions of wiring share the screen. Assistants read and write the
 * workspace over MCP; accounts — Google, Microsoft 365, anything with IMAP
 * and CalDAV — are what the workspace reads on your behalf. They are drawn the same way, a brand mark on a tile with a
 * one-line status, because the question a person brings here is the same for
 * both: what is connected, is it working, and how do I add or remove one.
 *
 * A tile is a summary; everything you can do to a connection lives in a
 * slide-over that opens from it. The earlier version put the setup guide and
 * the URL inline under each row, which made three connections a page of
 * config snippets. Now the list is the list.
 */

export type ConnectionRow = {
  id: string;
  name: string;
  client: string;
  token: string;
  /** What this one is SERVED. Not a permission — see src/lib/mcp/scopes.ts. */
  scope: McpScope;
  lastUsedAt: string | null;
  lastUsedFrom: string;
  /**
   * Made by the app signing in over OAuth rather than by pasting the URL. Its
   * URL below still works, but the app does not use it; rotating or deleting
   * the connection signs the app out.
   */
  signedIn?: boolean;
};

export type AccountsProps = {
  list: AccountView[];
  /** Whether an admin has configured each consent-screen provider. */
  googleReady: boolean;
  microsoftReady: boolean;
  /** The outcome of a connect that just came back from a provider, if one did. */
  notice: { ok: boolean; message: string } | null;
  /** The mail sweep, which reads these accounts on a schedule. Off by default. */
  sweep: {
    on: boolean;
    lastRunAt: string | null;
    note: string;
    mailConnected: boolean;
    calendarConnected: boolean;
    /** Empty when the instance's scheduler calls the mail sweep. */
    scheduleNote: string;
  };
};

/** The one-act credential that captures a posting from a phone. */
export type CaptureLinkProps = {
  exists: boolean;
  url: string;
  bookmarklet: string;
  captured: number;
  lastUsedAt: string | null;
  note: string;
};

/** The browser extension's key: the one address its options page asks for. */
export type ExtensionKeyProps = {
  exists: boolean;
  url: string;
  lastUsedAt: string | null;
  note: string;
};

function ago(iso: string | null) {
  if (!iso) return null;
  const seconds = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 30 ? `${days}d ago` : `${Math.round(days / 30)}mo ago`;
}

// ---------------------------------------------------------------------------
// Small parts
// ---------------------------------------------------------------------------

function CopyButton({
  value,
  label = "Copy",
  className,
  variant = "default",
}: {
  value: string;
  label?: string;
  className?: string;
  variant?: "default" | "ghost" | "outline" | "secondary";
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant={copied ? "secondary" : variant}
      size="sm"
      className={cn("shrink-0", className)}
      onClick={async () => {
        await copyText(value);
        setCopied(true);
        toast.success("Copied");
        setTimeout(() => setCopied(false), 2000);
      }}
    >
      {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
      {label}
    </Button>
  );
}

/** A config snippet with its own copy button. */
function CodeBlock({ code, label }: { code: string; label?: string }) {
  return (
    <div className="mt-2 overflow-hidden rounded-lg border">
      <div className="bg-muted/60 flex items-center justify-between gap-2 border-b px-3 py-1.5">
        <span className="text-muted-foreground font-mono text-[11px]">{label ?? "Config"}</span>
        <CopyButton value={code} variant="ghost" label="Copy" className="-my-1 h-7 px-2 text-[11px]" />
      </div>
      <pre className="bg-muted/25 overflow-x-auto px-3 py-2.5 font-mono text-[11.5px] leading-relaxed">
        {code}
      </pre>
    </div>
  );
}

/**
 * Copy the URL and open the client's add-a-server page in one press.
 *
 * The person lands on the client's add-a-server page with the URL already on
 * their clipboard. Where the link can pre-fill the form (Claude), there is
 * nothing to paste; where it can't (ChatGPT), they paste once. A failed copy
 * still opens the page; the URL is shown in the steps below for that case.
 */
function LaunchButton({
  href,
  label,
  url,
  prefills,
}: {
  href: string;
  label: string;
  url: string;
  prefills: boolean;
}) {
  return (
    <Button
      type="button"
      className="w-full"
      onClick={async () => {
        // Both start inside the click, before anything is awaited: Safari only
        // lets a page open a tab or touch the clipboard while the gesture is
        // still live. The tab is opened with an opener and then cut loose,
        // because asking for noopener up front makes window.open return null
        // and there would be no way to tell a blocked popup from a good one.
        const copied = copyText(url);
        const tab = window.open(href, "_blank");
        if (tab) tab.opener = null;
        try {
          await copied;
          toast.success(
            prefills
              ? "Filled in for you. Press Continue, then Add."
              : "URL copied. Paste it in, and you're done.",
          );
        } catch {
          toast.error("Couldn't copy the URL. Use the Copy button below.");
        }
        if (!tab) toast.message("Your browser blocked the new tab. Allow pop-ups and try again.");
      }}
    >
      <CopyIcon className="size-3.5" />
      {label}
      <ArrowUpRightIcon className="size-3.5" />
    </Button>
  );
}

function SetupGuide({ clientId, url }: { clientId: string; url: string }) {
  const recipe = MCP_CLIENTS.find((entry) => entry.id === clientId) ?? MCP_CLIENTS[0];
  const { launch, steps, docs, docsLabel } = setupFor(recipe, url);

  return (
    <div className="space-y-4">
      {launch?.download && (
        <Button asChild className="w-full">
          <a href={launch.href(url)} download>
            <DownloadIcon className="size-3.5" />
            {launch.label}
          </a>
        </Button>
      )}
      {launch && !launch.download && (
        <LaunchButton
          href={launch.href(url)}
          label={launch.label}
          url={url}
          prefills={launch.prefills ?? false}
        />
      )}
      <ol className="space-y-3">
        {steps.map((step, index) => (
          <li key={step.text} className="flex gap-3">
            <span className="bg-muted text-muted-foreground mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-md text-[11px] font-semibold tabular-nums">
              {index + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-muted-foreground text-sm">{step.text}</p>
              {/* The bare URL is shown once, under the steps, with its own Copy. */}
              {step.code && step.code !== url && <CodeBlock code={step.code} label={step.codeLabel} />}
            </div>
          </li>
        ))}
      </ol>
      <a
        href={docs}
        target="_blank"
        rel="noreferrer noopener"
        className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1 text-xs transition-colors"
      >
        {docsLabel ?? `${recipe.name} MCP docs`} <ArrowUpRightIcon className="size-3" />
      </a>
    </div>
  );
}

/** A status dot with a word: connected and used, connected and idle, or off. */
function Status({ tone, children }: { tone: "live" | "idle" | "off" | "warn"; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-xs",
        tone === "live" && "text-success",
        tone === "warn" && "text-destructive",
        (tone === "idle" || tone === "off") && "text-muted-foreground",
      )}
    >
      <span
        className={cn(
          "size-1.5 shrink-0 rounded-full",
          tone === "live" && "bg-success",
          tone === "warn" && "bg-destructive",
          tone === "idle" && "bg-muted-foreground/60",
          tone === "off" && "border-muted-foreground/50 border",
        )}
        aria-hidden
      />
      {children}
    </span>
  );
}

/**
 * One wired-up thing, as a row.
 *
 * A row rather than a tile because the answer a person wants here is a column
 * of yes/no, and a tile grid makes four connections take a screen to say what
 * four lines say. The whole row is the button; there is nothing to do to one
 * except open it.
 */
function WiredRow({
  mark,
  title,
  meta,
  status,
  onClick,
}: {
  mark: string;
  title: string;
  /** The line under the name: the client, or the account address. */
  meta?: string;
  status: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="bg-card hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-ring/50 group flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors focus-visible:ring-[3px] focus-visible:outline-none"
    >
      <ClientTile client={mark} size={32} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-medium">{title}</div>
        {/* The status drops under the name on a phone rather than off the row.
            "Is it set up" is the whole question this screen answers, so it is
            the last thing that should be hidden to save width. */}
        <div className="text-faint truncate text-xs sm:hidden">{status}</div>
        {meta && <div className="text-faint hidden truncate text-xs sm:block">{meta}</div>}
      </div>
      <div className="hidden shrink-0 sm:block">{status}</div>
      <ArrowUpRightIcon className="text-faint group-hover:text-foreground size-3.5 shrink-0 transition-colors" />
    </button>
  );
}

// ---------------------------------------------------------------------------
// The assistant slide-over
// ---------------------------------------------------------------------------

function ConnectionSheet({
  connection,
  baseUrl,
  counts,
  open,
  onOpenChange,
}: {
  connection: ConnectionRow;
  baseUrl: string;
  /** What Hired serves in all, for anyone who goes looking. Not on the page itself. */
  counts: { tools: number; admin: number; workflows: number };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [token, setToken] = useState(connection.token);
  const [name, setName] = useState(connection.name);
  const [renaming, setRenaming] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [client, setClient] = useState(connection.client);
  const [showOther, setShowOther] = useState(false);
  const [scope, setScope] = useState<McpScope>(connection.scope);
  const [test, setTest] = useState<{ ok: boolean; message: string } | null>(null);
  // Two transitions, not one: testing a connection and rotating its token are
  // different waits, and sharing a pending flag put a spinner on the Test
  // button while a rotate was in flight.
  const [testing, startTest] = useTransition();
  const [pending, startTransition] = useTransition();

  const label = clientName(connection.client);
  const url = `${baseUrl}/api/mcp/${token}`;
  const masked = url.replace(/(rsm_)([a-f0-9]{6})[a-f0-9]+/, "$1$2••••••••••••••••");
  const lastUsed = ago(connection.lastUsedAt);

  const runTest = () =>
    startTest(async () => {
      setTest(null);
      const result = await testConnectionAction(connection.id);
      setTest(
        result.ok
          ? { ok: true, message: `Answered with ${result.toolCount} tools` }
          : { ok: false, message: result.error },
      );
    });

  // Both of these break a working connection, both sit side by side at the
  // bottom of the panel a beginner opened to READ their URL, and both used to
  // fire on one click with no way back. The pipeline share already asks before
  // it revokes a link; these are the same act.
  const rotate = () => {
    if (
      !confirm(
        `Issue a new URL for "${connection.name}"? The one you have stops working straight away, and you will have to paste the new one into that app.`,
      )
    ) {
      return;
    }
    startTransition(async () => {
      const next = await rotateConnectionAction(connection.id);
      setToken(next);
      setTest(null);
      toast.success("New URL issued — paste it into that assistant");
    });
  };

  const remove = () => {
    if (
      !confirm(
        `Disconnect "${connection.name}"? It stops working straight away, and connecting again means pasting a new URL into that app.`,
      )
    ) {
      return;
    }
    startTransition(async () => {
      await deleteConnectionAction(connection.id);
      toast.success(`"${connection.name}" disconnected`);
      onOpenChange(false);
    });
  };

  const commitRename = () =>
    startTransition(async () => {
      setRenaming(false);
      if (name.trim() === connection.name) return;
      await renameConnectionAction(connection.id, name);
      toast.success("Renamed");
    });

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto p-5 sm:max-w-xl sm:p-6">
        <div className="flex items-start gap-3">
          <ClientTile client={connection.client} size={44} />
          <div className="min-w-0 flex-1">
            {renaming ? (
              <Input
                autoFocus
                value={name}
                onChange={(event) => setName(event.target.value)}
                onBlur={commitRename}
                onKeyDown={(event) => {
                  if (event.key === "Enter") commitRename();
                  if (event.key === "Escape") {
                    setName(connection.name);
                    setRenaming(false);
                  }
                }}
                className="h-9 max-w-64 text-base md:h-8"
              />
            ) : (
              <SheetTitle asChild>
                <button
                  type="button"
                  onClick={() => setRenaming(true)}
                  className="hover:text-primary max-w-full truncate text-left text-[17px] font-semibold tracking-tight transition-colors"
                  title="Rename"
                >
                  {name}
                </button>
              </SheetTitle>
            )}
            <SheetDescription asChild>
              <div className="text-muted-foreground mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs">
                {label !== name && (
                  <>
                    <span>{label}</span>
                    <span aria-hidden>·</span>
                  </>
                )}
                {connection.signedIn && (
                  <>
                    <span>connected by signing in</span>
                    <span aria-hidden>·</span>
                  </>
                )}
                {lastUsed ? (
                  <Status tone="live">
                    used {lastUsed}
                    {connection.lastUsedFrom ? ` from ${connection.lastUsedFrom}` : ""}
                  </Status>
                ) : (
                  <Status tone="idle">never used</Status>
                )}
              </div>
            </SheetDescription>
          </div>
          <Button variant="outline" size="sm" onClick={runTest} disabled={testing} className="mr-7">
            {testing ? (
              <LoaderCircleIcon className="size-3.5 animate-spin" />
            ) : (
              <ZapIcon className="size-3.5" />
            )}
            Test
          </Button>
        </div>

        <AnimatePresence initial={false}>
          {test && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden"
            >
              <div
                className={cn(
                  "mt-4 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs",
                  test.ok
                    ? "border-success/30 bg-success/8 text-success"
                    : "border-destructive/30 bg-destructive/8 text-destructive",
                )}
              >
                {test.ok ? (
                  <CheckIcon className="size-3.5 shrink-0" />
                ) : (
                  <CircleAlertIcon className="size-3.5 shrink-0" />
                )}
                {test.message}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Ordered by what the person came to do: pick the app, press the
            button, done. The URL sits under the steps for anyone pasting by
            hand, and everything that changes a working connection (scope, a
            new URL, disconnecting) is folded away under More options, because
            none of it is part of connecting and all of it used to be read
            first. Scope is a routing aid, not a permission; its blurb says so. */}
        <div className="mt-6 space-y-5">
          <div className="flex flex-wrap gap-1.5">
            {MCP_CLIENTS.filter(
              (entry) => entry.category !== "any" || showOther || clientsById.get(client)?.category === "any",
            ).map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setClient(entry.id)}
                title={entry.tagline}
                aria-pressed={client === entry.id}
                className={cn(
                  "flex min-h-11 shrink-0 items-center gap-1.5 rounded-control border px-2.5 text-xs font-medium whitespace-nowrap transition-colors md:min-h-8",
                  client === entry.id
                    ? "border-primary/50 bg-accent text-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <ClientMark client={entry.id} size={14} />
                {entry.name}
              </button>
            ))}
            {!showOther && clientsById.get(client)?.category !== "any" && (
              <button
                type="button"
                onClick={() => setShowOther(true)}
                className="text-muted-foreground hover:bg-accent/60 hover:text-foreground flex min-h-11 shrink-0 items-center rounded-control border px-2.5 text-xs font-medium md:min-h-8"
              >
                Other…
              </button>
            )}
          </div>

          <SetupGuide clientId={client} url={url} />

          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <code className="bg-muted/70 min-w-0 flex-1 truncate rounded-lg border px-3 py-2 font-mono text-[12.5px]">
                {revealed ? url : masked}
              </code>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setRevealed((value) => !value)}
                aria-label={revealed ? "Hide the URL" : "Show the URL"}
              >
                {revealed ? <EyeOffIcon /> : <EyeIcon />}
              </Button>
              <CopyButton value={url} label="Copy" />
            </div>
            <p className="text-muted-foreground text-xs">Your URL. Keep it private: it works like a password.</p>
          </div>

          <details className="group">
            <summary className="text-muted-foreground hover:text-foreground cursor-pointer text-xs font-medium select-none">
              More options
            </summary>
            <div className="mt-3 space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor={`scope-${connection.id}`} className="text-[13px] font-semibold">
                  Tools this app gets
                </Label>
                <Select
                  value={scope}
                  onValueChange={(next) => {
                    const chosen = next as McpScope;
                    setScope(chosen);
                    startTransition(async () => {
                      try {
                        await setConnectionScopeAction(connection.id, chosen);
                        toast.success(`Now served ${scopeLabel(chosen).toLowerCase()}`);
                      } catch (error) {
                        setScope(connection.scope);
                        toast.error(error instanceof Error ? error.message : "Could not change that.");
                      }
                    });
                  }}
                >
                  <SelectTrigger id={`scope-${connection.id}`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SCOPES.map((entry) => (
                      <SelectItem key={entry.key} value={entry.key}>
                        {entry.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-muted-foreground text-xs">{scopeBlurb(scope)}</p>
                <p className="text-faint text-xs">
                  Hired offers {counts.tools} tools
                  {counts.admin > 0 ? ` (${counts.admin} of them admin)` : ""} and {counts.workflows}{" "}
                  workflows in all.
                </p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={rotate} disabled={pending}>
                  <RefreshCwIcon className={cn("size-3.5", pending && "animate-spin")} /> New URL
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={remove}
                  disabled={pending}
                >
                  <Trash2Icon className="size-3.5" /> Disconnect
                </Button>
              </div>
            </div>
          </details>
        </div>
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// Picking a client
// ---------------------------------------------------------------------------

/** One way to connect an account: a link out to a consent screen, a form, or a promise. */
function AccountOption({
  mark,
  name,
  tagline,
  href,
  onClick,
  disabled,
  soon,
}: {
  mark: string;
  name: string;
  tagline: string;
  href?: string;
  onClick?: () => void;
  /** Why it cannot be used right now, in a sentence. */
  disabled?: string;
  soon?: boolean;
}) {
  const body = (
    <>
      <ClientTile client={mark} size={36} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 text-[13px] font-medium">
          {name}
          {soon && (
            <span className="bg-muted text-muted-foreground rounded-chip px-1.5 py-0.5 text-[10.5px] font-medium">
              Coming soon
            </span>
          )}
        </div>
        <div className="text-faint text-xs leading-snug">{disabled ?? tagline}</div>
      </div>
      {!disabled && !soon && <PlusIcon className="text-faint size-4 shrink-0" />}
    </>
  );
  const className = cn(
    "flex items-center gap-3 rounded-xl border p-3 text-left transition-colors",
    disabled || soon
      ? "opacity-60"
      : "hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-ring/50 focus-visible:ring-[3px] focus-visible:outline-none",
  );
  if (disabled || soon) return <div className={className}>{body}</div>;
  if (href) {
    return (
      <a href={href} className={className}>
        {body}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} className={className}>
      {body}
    </button>
  );
}

/**
 * The library: everything that can be wired to this workspace, in one place.
 *
 * It replaced a picker that listed only the MCP clients, which quietly said
 * that adding an assistant and connecting Google were different kinds of act.
 * They are the same act from a person's side — "wire this thing up" — so both
 * live here, one tab each, and the screen behind them is a status row rather
 * than two grids of the same tiles.
 *
 * Everything is listed, connected or not. A row for a client you already use
 * says so and opens it rather than making a second connection; that is
 * deliberate, because "did I already add Cursor?" is the question this page
 * exists to answer, and hiding what is already on makes it unanswerable.
 */
function LibrarySheet({
  open,
  onOpenChange,
  connections,
  onPick,
  onOpenConnection,
  accounts,
  onOpenAccount,
  onImap,
  pending,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connections: ConnectionRow[];
  onPick: (client: string) => void;
  onOpenConnection: (id: string) => void;
  accounts: AccountsProps;
  onOpenAccount: (id: string) => void;
  onImap: () => void;
  pending: boolean;
}) {
  const products = MCP_CLIENTS.filter((entry) => entry.category !== "any");
  const generic = MCP_CLIENTS.filter((entry) => entry.category === "any");
  const mine = new Map<string, ConnectionRow>();
  for (const connection of connections) {
    if (!mine.has(connection.client)) mine.set(connection.client, connection);
  }

  const option = (entry: (typeof MCP_CLIENTS)[number]) => {
    const existing = mine.get(entry.id);
    return (
      <button
        key={entry.id}
        type="button"
        disabled={pending}
        onClick={() => (existing ? onOpenConnection(existing.id) : onPick(entry.id))}
        className="hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-ring/50 flex items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:ring-[3px] focus-visible:outline-none disabled:opacity-60"
      >
        <ClientTile client={entry.id} size={36} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium">{entry.name}</div>
          <div className="text-faint truncate text-xs">{entry.tagline}</div>
        </div>
        {existing ? (
          <Status tone="live">Connected</Status>
        ) : (
          <PlusIcon className="text-faint size-4 shrink-0" />
        )}
      </button>
    );
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full overflow-y-auto p-5 sm:max-w-xl sm:p-6">
        <SheetTitle className="text-[17px] font-semibold tracking-tight">Add a connection</SheetTitle>
        <SheetDescription className="mt-1 text-xs">
          Assistants read and write everything here on your behalf. Accounts are what it
          reads on your behalf.
        </SheetDescription>

        <Tabs defaultValue="assistants" className="mt-5">
          <TabsList>
            <TabsTrigger value="assistants">
              <ZapIcon className="hidden size-3.5 sm:block" /> Assistants
            </TabsTrigger>
            <TabsTrigger value="accounts">
              <MailIcon className="hidden size-3.5 sm:block" /> Accounts
            </TabsTrigger>
          </TabsList>

          <TabsContent value="assistants" className="mt-4">
            <p className="text-muted-foreground mb-3 text-xs">
              Each client gets its own URL, so one can be cut off later without breaking the
              rest. Pick where you are pasting it and the setup steps follow.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{products.map(option)}</div>
            <div className="text-faint mt-5 mb-2 text-[11.5px] font-medium tracking-wide uppercase">
              Anything else
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">{generic.map(option)}</div>
          </TabsContent>

          <TabsContent value="accounts" className="mt-4">
            <p className="text-muted-foreground mb-3 text-xs">
              Live and read-only. Nothing is copied in here — every screen asks at
              the moment you open it, and disconnecting deletes the only thing held. Connect
              more than one if recruiters write to more than one.
            </p>
            {accounts.list.length > 0 && (
              <div className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {accounts.list.map((account) => (
                  <button
                    key={account.id}
                    type="button"
                    onClick={() => onOpenAccount(account.id)}
                    className="hover:border-primary/40 hover:bg-accent/40 focus-visible:ring-ring/50 flex items-center gap-3 rounded-xl border p-3 text-left transition-colors focus-visible:ring-[3px] focus-visible:outline-none"
                  >
                    <ClientTile client={markFor(account.provider)} size={36} />
                    <div className="min-w-0 flex-1">
                      <div className="text-[13px] font-medium">{account.label || account.providerLabel}</div>
                      <div className="text-faint truncate text-xs">{account.email}</div>
                    </div>
                    {account.lastError ? (
                      <Status tone="warn">Needs you</Status>
                    ) : (
                      <Status tone="live">Connected</Status>
                    )}
                  </button>
                ))}
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <AccountOption
                mark="google"
                name="Google"
                tagline="Gmail and Google Calendar. Leave either unticked."
                href="/api/auth/google?data=1"
                disabled={accounts.googleReady ? undefined : "Needs an admin: Admin → Configuration → Sign-in."}
              />
              <AccountOption
                mark="microsoft"
                name="Microsoft 365"
                tagline="Outlook mail and calendar, work or Outlook.com."
                href="/api/auth/microsoft"
                disabled={accounts.microsoftReady ? undefined : "Needs an admin: Admin → Configuration → Accounts."}
              />
              <AccountOption
                mark="imap"
                name="Any other provider"
                tagline="IMAP and CalDAV: Fastmail, iCloud, Yahoo, self-hosted."
                onClick={onImap}
              />
            </div>
            <div className="text-faint mt-5 mb-2 text-[11.5px] font-medium tracking-wide uppercase">
              Where you get nudged
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <AccountOption mark="slack" name="Slack" tagline="Follow-ups due and interviews today, in a channel." soon />
              <AccountOption mark="discord" name="Discord" tagline="The same, in a server you already have open." soon />
            </div>
          </TabsContent>
        </Tabs>
      </SheetContent>
    </Sheet>
  );
}

// ---------------------------------------------------------------------------
// The panel
// ---------------------------------------------------------------------------

export function ConnectionsPanel({
  baseUrl,
  connections,
  toolCount,
  adminToolCount,
  isAdmin,
  promptCount,
  accounts,
  captureLink,
  extensionKey,
  autoConnect = false,
}: {
  baseUrl: string;
  connections: ConnectionRow[];
  toolCount: number;
  adminToolCount: number;
  isAdmin: boolean;
  promptCount: number;
  accounts: AccountsProps;
  captureLink: CaptureLinkProps;
  extensionKey: ExtensionKeyProps;
  /** Open the first connection's panel on arrival: ?connect=1, from "Show me how". */
  autoConnect?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [sweeping, startSweeping] = useTransition();
  const [capturing, startCapturing] = useTransition();
  const [keying, startKeying] = useTransition();
  const [picking, setPicking] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [openAccountId, setOpenAccountId] = useState<string | null>(null);
  const [imap, setImap] = useState<{ open: boolean; prefill: AccountView | null }>({ open: false, prefill: null });
  const used = useMemo(() => connections.filter((c) => c.lastUsedAt).length, [connections]);
  const showSweep = accounts.sweep.mailConnected || accounts.sweep.on;
  // Nothing has ever called in and there is one connection: the Start here
  // card is the way in, so the header button and the "never used" row that
  // open the same panel stand down until it has been used once.
  const firstRun = used === 0 && connections.length === 1;

  const add = (client: string) =>
    startTransition(async () => {
      const created = await createConnectionAction({ client, name: clientName(client) });
      setPicking(false);
      toast.success("Connection added — the URL is in the panel");
      if (created?.id) setOpenId(created.id);
    });

  // "Show me how" on Today lands here to connect, not to read a settings page,
  // so the panel opens on arrival. Once: closing it must not reopen it, and the
  // address keeps no ?connect=1 for a reload to trip over.
  useEffect(() => {
    if (!autoConnect || connections.length === 0) return;
    setOpenId(connections[0].id);
    const url = new URL(window.location.href);
    url.searchParams.delete("connect");
    window.history.replaceState(null, "", url.toString());
    // Arrival only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openConnection = connections.find((connection) => connection.id === openId) ?? null;
  const openAccount = accounts.list.find((account) => account.id === openAccountId) ?? null;


  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">Connections</h2>
          <p className="text-muted-foreground text-sm">
            {connections.length === 1 ? "1 assistant" : `${connections.length} assistants`}
            {used > 0 && connections.length > 1 && `, ${used} in use`} ·{" "}
            {accounts.list.length === 0
              ? "no accounts"
              : accounts.list.length === 1
                ? "1 account"
                : `${accounts.list.length} accounts`}
          </p>
        </div>
        {!firstRun && (
          <Button size="sm" onClick={() => setPicking(true)} disabled={pending}>
            {pending ? (
              <LoaderCircleIcon className="size-3.5 animate-spin" />
            ) : (
              <PlusIcon className="size-3.5" />
            )}
            Connect
          </Button>
        )}
      </div>

      {/* Nothing has ever called in.
          This page is where "Let Claude do the typing" sends somebody, and
          what greeted them was a quiet row that looked like a status line
          rather than a thing to click. One sentence on what it buys and one
          button that opens the panel for them: the instructions inside it are
          already good, the problem was only ever getting there. */}
      {used === 0 && connections.length > 0 && (
        <button
          type="button"
          onClick={() => setOpenId(connections[0].id)}
          className="border-primary/30 bg-primary-tint hover:border-primary/50 flex w-full items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition-colors"
        >
          <span className="min-w-0 flex-1">
            <span className="block text-[13.5px] font-medium">Start here: connect Claude or ChatGPT</span>
            <span className="text-muted-foreground block text-[13px]">About a minute. Optional.</span>
          </span>
          <span className="text-primary shrink-0 text-[13px] font-medium">Connect →</span>
        </button>
      )}

      {accounts.notice && (
        <div
          className={cn(
            "flex items-start gap-2 rounded-lg border px-3 py-2 text-[13px]",
            accounts.notice.ok
              ? "border-success/30 bg-success/8 text-success"
              : "border-destructive/30 bg-destructive/8 text-destructive",
          )}
        >
          {accounts.notice.ok ? (
            <CheckIcon className="mt-0.5 size-3.5 shrink-0" />
          ) : (
            <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
          )}
          {accounts.notice.message}
        </div>
      )}

      {/* One row, not two grids.
          What is wired up is a short list and the question about it is short
          too — is this on, and does it need me. Two labelled grids of the same
          tile spent most of a screen restating that an assistant and an
          account are different kinds of thing, which is a distinction the
          library makes when you are adding one and nobody needs while reading.
          Adding anything is the button above; this is the answer, at a glance. */}
      <section className="space-y-2">
        {(firstRun ? [] : connections).map((connection) => {
          const label = clientName(connection.client);
          const lastUsed = ago(connection.lastUsedAt);
          return (
            <WiredRow
              key={connection.id}
              mark={connection.client}
              title={connection.name}
              meta={label !== connection.name ? label : "Assistant"}
              status={
                lastUsed ? (
                  <Status tone="live">used {lastUsed}</Status>
                ) : (
                  <Status tone="idle">never used</Status>
                )
              }
              onClick={() => setOpenId(connection.id)}
            />
          );
        })}

        {accounts.list.map((account) => {
          const words = featureWords(account.provider);
          return (
            <WiredRow
              key={account.id}
              mark={markFor(account.provider)}
              title={account.label || account.providerLabel}
              meta={account.email}
              status={
                account.lastError ? (
                  <Status tone="warn">Needs reconnecting</Status>
                ) : (
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <Status tone={account.mail ? "live" : "off"}>
                      <MailIcon className="size-3" /> {words.mail}
                    </Status>
                    <Status tone={account.calendar ? "live" : "off"}>
                      <CalendarIcon className="size-3" /> {words.calendar}
                    </Status>
                  </span>
                )
              }
              onClick={() => setOpenAccountId(account.id)}
            />
          );
        })}

        <button
          type="button"
          onClick={() => setPicking(true)}
          disabled={pending}
          className="text-muted-foreground hover:border-primary/40 hover:text-foreground focus-visible:ring-ring/50 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed px-3 py-2.5 text-[13px] transition-colors focus-visible:ring-[3px] focus-visible:outline-none disabled:opacity-60"
        >
          {pending ? (
            <LoaderCircleIcon className="size-3.5 animate-spin" />
          ) : (
            <PlusIcon className="size-3.5" />
          )}
          Add an assistant or an account
        </button>
      </section>

      {/* Two settings, not two screens.
          The sweep and the capture link both belong to the wiring above — one
          reads the accounts, the other is a narrower credential than the
          connection URLs — so they sit under the list rather than growing a tab
          apiece. Neither costs a click in its default, off, state. */}
      <section className="space-y-3 rounded-xl border px-4 py-3.5">
        {/* The sweep reads a mailbox, so with none connected it was a switch
            that could not be pressed and a paragraph about something you do
            not have. It appears with the first mailbox — or stays while it is
            on, so a disconnected account cannot strand it out of sight. */}
        {showSweep && (
          <>
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <Label htmlFor="mail-sweep" className="text-[13.5px] font-medium">
                  Read new mail and queue what it finds
                </Label>
                <p className="text-muted-foreground mt-0.5 text-[13px]">
                  Once an hour, look through the accounts above for mail from the companies and people
                  already on your pipeline{accounts.sweep.calendarConnected ? ", and at meetings booked with them," : ""}{" "}
                  and put what it finds on your dashboard to accept or dismiss. It never writes to your
                  pipeline on its own, and it never looks outside the addresses your own records name.
                </p>
                {!accounts.sweep.mailConnected && (
                  <p className="text-faint mt-1 text-[12px]">
                    Connect a mailbox above and this switch starts working.
                  </p>
                )}
                {accounts.sweep.on && accounts.sweep.scheduleNote && (
                  <p className="text-faint mt-1 text-[12px]">{accounts.sweep.scheduleNote}</p>
                )}
                {accounts.sweep.on && accounts.sweep.lastRunAt && (
                  <p className="text-faint mt-1 text-[12px]">
                    Last looked {ago(accounts.sweep.lastRunAt)}
                    {accounts.sweep.note ? ` · ${accounts.sweep.note}` : ""}
                  </p>
                )}
              </div>
              <Switch
                id="mail-sweep"
                checked={accounts.sweep.on}
                disabled={!accounts.sweep.mailConnected || sweeping}
                onCheckedChange={(next) =>
                  startSweeping(async () => {
                    try {
                      await setMailSweepAction(next);
                      toast.success(next ? "The sweep is on" : "The sweep is off");
                    } catch (error) {
                      toast.error(error instanceof Error ? error.message : "Could not change that.");
                    }
                  })
                }
              />
            </div>
          </>
        )}

        <div className={cn(showSweep && "border-t pt-3")}>
          {captureLink.exists ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13.5px] font-medium">Capture link</p>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={capturing}
                    onClick={() =>
                      startCapturing(async () => {
                        await mintCaptureLinkAction();
                        toast.success("Rotated — the old link no longer works");
                      })
                    }
                  >
                    Rotate
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    className="text-muted-foreground hover:text-destructive"
                    disabled={capturing}
                    onClick={() =>
                      startCapturing(async () => {
                        await revokeCaptureLinkAction();
                        toast.success("Revoked");
                      })
                    }
                  >
                    Revoke
                  </Button>
                </div>
              </div>
              <p className="text-muted-foreground text-[13px]">
                Drag this to your bookmark bar, or make it an iOS Shortcut. Tap it on a job posting
                and the role lands on your wishlist without opening the app. It is a password —
                anyone holding it can add applications here — so never paste it anywhere that
                unfurls links.
              </p>
              {captureLink.note ? (
                <p className="text-faint text-[12px]">{captureLink.note}</p>
              ) : (
                <>
                  <CodeBlock code={captureLink.bookmarklet} label="Bookmarklet" />
                  <div className="flex items-center gap-2">
                    <code className="text-faint min-w-0 flex-1 truncate text-[12px]">
                      {captureLink.url}
                    </code>
                    <CopyButton value={captureLink.url} label="Copy URL" variant="ghost" />
                  </div>
                  {/* Setting a phone up is the reason this link exists, and
                      typing a 40-character token on one is where people give
                      up. Shown on request only: it is a password on screen. */}
                  <details className="group">
                    <summary className="text-muted-foreground hover:text-foreground cursor-pointer text-[12.5px]">
                      Set up your phone with a QR code
                    </summary>
                    <div className="mt-2 flex flex-wrap items-start gap-3">
                      <QrCode value={captureLink.url} label="QR code for your capture link" />
                      <p className="text-muted-foreground max-w-xs text-[12.5px]">
                        On an iPhone, scan it with the camera, copy the link, and paste it into a
                        Shortcut that opens it with the page&apos;s address on the end. On Android,
                        install Hired to your home screen instead: it then appears in the Share menu
                        of any browser, with no link needed.
                      </p>
                    </div>
                  </details>
                </>
              )}
              <p className="text-faint text-[12px]">
                {captureLink.captured === 0
                  ? "Nothing captured yet"
                  : `${captureLink.captured} captured`}
                {captureLink.lastUsedAt ? ` · last used ${ago(captureLink.lastUsedAt)}` : ""}
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-muted-foreground text-[13px]">
                Capture a posting from your phone with one tap, without opening the app.
              </p>
              <Button
                variant="outline"
                size="xs"
                disabled={capturing}
                onClick={() =>
                  startCapturing(async () => {
                    await mintCaptureLinkAction();
                    toast.success("Capture link created");
                  })
                }
              >
                Create a capture link
              </Button>
            </div>
          )}
        </div>

        <div className="border-t pt-3">
          {extensionKey.exists ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[13.5px] font-medium">Browser extension</p>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="ghost"
                    size="xs"
                    disabled={keying}
                    onClick={() =>
                      startKeying(async () => {
                        await mintExtensionKeyAction();
                        toast.success("Rotated — paste the new address into the extension");
                      })
                    }
                  >
                    Rotate
                  </Button>
                  <Button
                    variant="ghost"
                    size="xs"
                    className="text-muted-foreground hover:text-destructive"
                    disabled={keying}
                    onClick={() =>
                      startKeying(async () => {
                        await revokeExtensionKeyAction();
                        toast.success("Revoked");
                      })
                    }
                  >
                    Revoke
                  </Button>
                </div>
              </div>
              <p className="text-muted-foreground text-[13px]">
                Paste this into the Hired extension&apos;s options. It reads your contact lines and
                your answers bank to fill forms, and can add postings to your wishlist. It cannot
                change anything else, but it is a password: keep it out of anything that syncs or
                unfurls links.
              </p>
              {extensionKey.note ? (
                <p className="text-faint text-[12px]">{extensionKey.note}</p>
              ) : (
                <div className="flex items-center gap-2">
                  <code className="text-faint min-w-0 flex-1 truncate text-[12px]">{extensionKey.url}</code>
                  <CopyButton value={extensionKey.url} label="Copy address" variant="ghost" />
                </div>
              )}
              <p className="text-faint text-[12px]">
                {extensionKey.lastUsedAt ? `Last used ${ago(extensionKey.lastUsedAt)}` : "Not used yet"}
                {" · "}
                <a
                  href="https://docs.hired.tools/guides/browser-extension"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:underline"
                >
                  How to install it
                </a>
              </p>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-muted-foreground text-[13px]">
                Save postings, see who you know there, and fill application forms from your browser.
              </p>
              <Button
                variant="outline"
                size="xs"
                disabled={keying}
                onClick={() =>
                  startKeying(async () => {
                    await mintExtensionKeyAction();
                    toast.success("Extension key created");
                  })
                }
              >
                Set up the extension
              </Button>
            </div>
          )}
        </div>
      </section>

      <p className="text-muted-foreground text-xs leading-relaxed">
        Every connection here is yours alone: nobody else&apos;s data is reachable through one.
        The assistant URLs are passwords for your account, so treat them like passwords.
      </p>

      {openConnection && (
        <ConnectionSheet
          key={openConnection.id}
          connection={openConnection}
          baseUrl={baseUrl}
          counts={{ tools: toolCount, admin: isAdmin ? adminToolCount : 0, workflows: promptCount }}
          open
          onOpenChange={(next) => {
            if (!next) setOpenId(null);
          }}
        />
      )}

      <LibrarySheet
        open={picking}
        onOpenChange={setPicking}
        connections={connections}
        onPick={add}
        onOpenConnection={(id) => {
          setPicking(false);
          setOpenId(id);
        }}
        accounts={accounts}
        onOpenAccount={(id) => {
          setPicking(false);
          setOpenAccountId(id);
        }}
        onImap={() => {
          setPicking(false);
          setImap({ open: true, prefill: null });
        }}
        pending={pending}
      />

      {openAccount && (
        <AccountSheet
          key={openAccount.id}
          account={openAccount}
          open
          onOpenChange={(next) => {
            if (!next) setOpenAccountId(null);
          }}
          onReconnectImap={(account) => {
            setOpenAccountId(null);
            setImap({ open: true, prefill: account });
          }}
        />
      )}

      {imap.open && (
        <ImapSheet
          key={imap.prefill?.id ?? "new"}
          open
          onOpenChange={(next) => {
            if (!next) setImap({ open: false, prefill: null });
          }}
          prefill={imap.prefill}
        />
      )}
    </div>
  );
}
