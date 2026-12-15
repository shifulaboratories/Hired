"use client";

import { useState, useTransition } from "react";
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  Link2Icon,
  Link2OffIcon,
  LoaderCircleIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { useT } from "@/components/locale";
import { publishResumeAction, setResumeBadgeAction, unpublishResumeAction } from "@/server/actions";

/**
 * Publishing lives outside the editor's autosave on purpose. Everything else on
 * this screen saves as you type; a public link should change only when somebody
 * decides it should, and unpublishing is destructive enough to deserve a click.
 */
export function ShareButton({
  id,
  initialUrl,
  badge,
}: {
  id: string;
  initialUrl: string | null;
  /** The Made with Hired line under the page. Hiding it can be a paid feature. */
  badge: { show: boolean; canHide: boolean };
}) {
  const [url, setUrl] = useState(initialUrl);
  const [showBadge, setShowBadge] = useState(badge.show);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const t = useT();

  const copy = async (value: string) => {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    toast.success(t("resumes.share.linkCopied"));
    setTimeout(() => setCopied(false), 2000);
  };

  const publish = () =>
    startTransition(async () => {
      const result = await publishResumeAction(id);
      setUrl(result.url);
      await copy(result.url);
      toast.success(t("resumes.share.published"));
    });

  const toggleBadge = () =>
    startTransition(async () => {
      const next = !showBadge;
      try {
        await setResumeBadgeAction(id, next);
        setShowBadge(next);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("resumes.share.badgeFailed"));
      }
    });

  const unpublish = () =>
    startTransition(async () => {
      await unpublishResumeAction(id);
      setUrl(null);
      toast.success(t("resumes.share.withdrawn"));
    });

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant={url ? "secondary" : "outline"} size="sm">
          <Link2Icon className="size-4" />
          {url ? t("resumes.share.live") : t("resumes.share.share")}
        </Button>
      </PopoverTrigger>

      <PopoverContent align="end" className="w-96">
        {url ? (
          <div className="space-y-3">
            <div>
              <div className="text-[13px] font-medium">{t("resumes.share.anyone")}</div>
              <p className="text-muted-foreground text-xs">
                {t("resumes.share.notIndexed")}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <code className="bg-muted/70 min-w-0 flex-1 truncate rounded-lg border px-2.5 py-2 font-mono text-[12px]">
                {url}
              </code>
              <Button
                variant={copied ? "secondary" : "default"}
                size="sm"
                onClick={() => copy(url)}
              >
                {copied ? <CheckIcon className="size-3.5" /> : <CopyIcon className="size-3.5" />}
                {copied ? t("common.copied") : t("common.copy")}
              </Button>
            </div>

            <Button asChild variant="ghost" size="sm" className="w-full justify-start">
              <a href={url} target="_blank" rel="noreferrer noopener">
                <ExternalLinkIcon className="size-3.5" /> {t("resumes.share.openPublic")}
              </a>
            </Button>

            <label className="flex items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={showBadge}
                disabled={pending || (showBadge && !badge.canHide)}
                onChange={toggleBadge}
              />
              <span>
                <span className="font-medium">{t("resumes.share.badge")}</span>
                <span className="text-muted-foreground block">
                  {showBadge && !badge.canHide
                    ? t("resumes.share.badgePaid")
                    : t("resumes.share.badgeHint")}
                </span>
              </span>
            </label>

            <Separator />

            <div className="flex items-start justify-between gap-3">
              <p className="text-muted-foreground text-xs">
                {t("resumes.share.withdrawHint")}
              </p>
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive shrink-0"
                disabled={pending}
                onClick={unpublish}
              >
                <Link2OffIcon className="size-3.5" /> {t("resumes.share.withdraw")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div>
              <div className="text-[13px] font-medium">{t("resumes.share.title")}</div>
              <p className="text-muted-foreground text-xs">
                {t("resumes.share.intro")}
              </p>
            </div>
            <Button variant="default" size="sm" className="w-full" disabled={pending} onClick={publish}>
              {pending ? (
                <LoaderCircleIcon className="size-3.5 animate-spin" />
              ) : (
                <Link2Icon className="size-3.5" />
              )}
              {t("resumes.share.create")}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
