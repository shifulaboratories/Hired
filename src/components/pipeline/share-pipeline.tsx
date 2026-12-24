"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckIcon, CopyIcon, Share2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { sharePipelineAction, unsharePipelineAction } from "@/server/actions";
import { useT } from "@/components/locale";
import { copyText } from "@/lib/copy-text";

/**
 * Hand someone a link to the pipeline.
 *
 * The copy here does real work: a person about to send this needs to know
 * exactly what the other end will see, and "read-only" alone does not answer
 * that. Naming what is withheld — salary, notes, contacts — is the difference
 * between sharing confidently and not sharing at all.
 *
 * Two links, not one. When a saved view is open there is a second button that
 * shares only what that view shows, and it is usually the one somebody wants:
 * "everything I have from a referral" is a reasonable thing to send a friend
 * and the whole board is not. They are separate addresses with separate
 * switches, so revoking one leaves the other alone.
 */
export function SharePipeline({
  initial,
  view,
}: {
  initial: { url: string; includeClosed: boolean } | null;
  /** The saved view currently open, and its own link if it has one. */
  view?: { id: string; name: string; share: { url: string; includeClosed: boolean } | null };
}) {
  const router = useRouter();
  const t = useT();
  const [share, setShare] = useState(initial);
  const [viewShare, setViewShare] = useState(view?.share ?? null);
  const [copied, setCopied] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // The open view changes as you click around behind the menu.
  const [seenView, setSeenView] = useState(view?.id ?? null);
  if (seenView !== (view?.id ?? null)) {
    setSeenView(view?.id ?? null);
    setViewShare(view?.share ?? null);
  }

  const create = (includeClosed: boolean, savedViewId?: string) =>
    startTransition(async () => {
      try {
        const result = await sharePipelineAction(includeClosed, savedViewId ?? null);
        const next = { url: result.url, includeClosed: result.includeClosed };
        if (savedViewId) setViewShare(next);
        else setShare(next);
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("board.share.createFailed"));
      }
    });

  const revoke = (savedViewId?: string) => {
    if (
      !confirm(t("board.share.confirmStop"))
    )
      return;
    startTransition(async () => {
      await unsharePipelineAction(savedViewId ?? null);
      if (savedViewId) setViewShare(null);
      else setShare(null);
      toast.success(t("board.share.revoked"));
      router.refresh();
    });
  };

  const copy = (which: string, url: string) => {
    if (!url) return;
    void copyText(url);
    setCopied(which);
    setTimeout(() => setCopied(null), 1600);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Share2Icon className="size-3.5" />
          {share || viewShare ? t("board.share.shared") : t("board.share.share")}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="start" className="w-80 space-y-3 p-3">
        <LinkPanel
          title={t("board.share.wholeTitle")}
          share={share}
          pending={pending}
          copied={copied === "all"}
          onCopy={() => copy("all", share?.url ?? "")}
          onCreate={(closed) => create(closed)}
          onRevoke={() => revoke()}
          blurb={t("board.share.wholeBlurb")}
        />

        {view && (
          <>
            <div className="border-t" />
            <LinkPanel
              title={t("board.share.viewTitle", { name: view.name })}
              share={viewShare}
              pending={pending}
              copied={copied === "view"}
              onCopy={() => copy("view", viewShare?.url ?? "")}
              onCreate={(closed) => create(closed, view.id)}
              onRevoke={() => revoke(view.id)}
              blurb={t("board.share.viewBlurb")}
            />
          </>
        )}

        <p className="text-muted-foreground text-[12px] leading-snug">
          {t("board.share.whatTheySee")}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * One link and its switches. Two of these, or one on a board with no view
 * open — the alternative was a component that branched on which link it was
 * drawing in six places.
 */
function LinkPanel({
  title,
  blurb,
  share,
  pending,
  copied,
  onCopy,
  onCreate,
  onRevoke,
}: {
  title: string;
  blurb: string;
  share: { url: string; includeClosed: boolean } | null;
  pending: boolean;
  copied: boolean;
  onCopy: () => void;
  onCreate: (includeClosed: boolean) => void;
  onRevoke: () => void;
}) {
  const t = useT();
  if (!share) {
    return (
      <div className="space-y-2">
        <div className="text-[13px] font-medium">{title}</div>
        <p className="text-muted-foreground text-[12.5px] leading-snug">{blurb}</p>
        <Button size="sm" className="w-full" onClick={() => onCreate(false)} disabled={pending}>
          {t("board.share.create")}
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="text-[13px] font-medium">{title}</div>
      <div className="flex gap-1.5">
        <input
          readOnly
          value={share.url}
          onFocus={(event) => event.currentTarget.select()}
          className="border-input bg-inset shadow-field rounded-control h-9 min-w-0 flex-1 border px-2 text-[12px] outline-none md:h-8"
        />
        <Button variant="outline" size="sm" onClick={onCopy} aria-label={copied ? t("common.copied") : t("common.copy")}>
          {copied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </div>

      <label className="flex items-center gap-2.5 text-[13px]">
        <Switch
          checked={share.includeClosed}
          onCheckedChange={(checked) => onCreate(checked)}
          disabled={pending}
        />
        {t("board.share.includeClosed")}
      </label>

      <Button
        variant="ghost"
        size="sm"
        className="text-destructive w-full"
        onClick={onRevoke}
        disabled={pending}
      >
        {t("board.share.stop")}
      </Button>
    </div>
  );
}
