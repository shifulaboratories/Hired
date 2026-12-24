"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CopyIcon,
  DownloadIcon,
  GitBranchIcon,
  Link2Icon,
  LinkIcon,
  MoreVerticalIcon,
  PenLineIcon,
  StarIcon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useT } from "@/components/locale";
import { RESUME_TEMPLATES } from "@/lib/resume-templates";
import { templateText } from "@/components/resume/template-gallery";
import {
  deleteResumeAction,
  duplicateResumeAction,
  updateResumeAction,
} from "@/server/actions";
import { copyText } from "@/lib/copy-text";

/**
 * One resume in the grid. The thumbnail comes in as a server-rendered slot —
 * the document itself never becomes client work — and the card around it is a
 * client component so the actions that used to require opening the editor
 * (favourite, duplicate, PDF, copy link, delete) are one click from here.
 *
 * Deliberately NOT one big <Link>: the star, the menu and the badges are
 * interactive, and nesting controls inside an anchor is how a click on "delete"
 * also navigates. The thumbnail and the title are the links.
 */
export function ResumeCard({
  id,
  name,
  target,
  template,
  pages,
  publicUrl,
  photoOnPublicPage,
  applications,
  outcomes,
  lineage,
  variants,
  isFavorite: initialFavorite,
  updatedLabel,
  children,
}: {
  id: string;
  name: string;
  target: string;
  template: string;
  /** Estimated page count, computed server-side from the same gauge the editor shows. */
  pages: number;
  /** The live public link, or null when unpublished. */
  publicUrl: string | null;
  /** True when the public page shows the owner's photo — worth a louder tooltip. */
  photoOnPublicPage: boolean;
  applications: number;
  /** Where the applications this resume went out with actually got to. */
  outcomes: { sent: number; interviewed: number; offers: number };
  /** Set when this is a tailored variant: who it came from, and what changed. */
  /** `changes` is already in the screen's language (diff-summary.ts). */
  lineage: { baseId: string; baseName: string; changes: string } | null;
  /** How many variants have been tailored from this one. */
  variants: number;
  isFavorite: boolean;
  updatedLabel: string;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const t = useT();
  const templateRow = RESUME_TEMPLATES.find((row) => row.key === template);
  const [pending, startTransition] = useTransition();
  // Optimistic: the star flips immediately, the revalidated grid re-orders on
  // its own time. Rendering `initialFavorite` until the server round-trip made
  // the click feel dead.
  const [favorite, setFavorite] = useState(initialFavorite);

  // Follow the server when it disagrees — this card instance survives
  // revalidations, and a favourite toggled in the editor (or another tab)
  // arrives here as a prop change, not a remount.
  useEffect(() => {
    setFavorite(initialFavorite);
  }, [initialFavorite]);

  const toggleFavorite = () => {
    const next = !favorite;
    setFavorite(next);
    startTransition(async () => {
      try {
        await updateResumeAction(id, { isFavorite: next });
      } catch {
        setFavorite(!next);
        toast.error(t("resumes.card.favoriteFailed"));
      }
    });
  };

  const copyLink = async () => {
    if (!publicUrl) return;
    await copyText(publicUrl);
    toast.success(t("resumes.card.linkCopied"));
  };

  return (
    <Card className="group overflow-hidden p-0 transition-shadow duration-200 ease-[var(--ease-settle)] hover:shadow-raised">
      {/* Live thumbnail of the actual document */}
      <Link
        href={`/resumes/${id}`}
        aria-label={t("resumes.card.open", { name })}
        className="relative block border-b"
      >
        {children}
        {/* The page is cropped, so fade the cut rather than ending it on a
            hard line mid-sentence. The paper is white in both themes. */}
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-10 bg-gradient-to-t from-white to-transparent" />
      </Link>

      <CardContent className="pt-4">
        <div className="flex items-start gap-1">
          <div className="min-w-0 flex-1">
            <Link
              href={`/resumes/${id}`}
              className="block truncate text-sm font-semibold hover:underline"
            >
              {name}
            </Link>
            <div className="text-muted-foreground truncate text-xs">
              {target || t("resumes.card.noTarget")}
            </div>
            {lineage && (
              <Link
                href={`/resumes/${lineage.baseId}`}
                className="text-muted-foreground hover:text-foreground mt-1 flex items-center gap-1 text-[11px] transition-colors"
                title={t("resumes.card.tailoredFrom", { name: lineage.baseName })}
              >
                <GitBranchIcon className="size-3 shrink-0" />
                <span className="truncate">
                  {t("resumes.card.from", { name: lineage.baseName })}
                  {lineage.changes && ` · ${lineage.changes}`}
                </span>
              </Link>
            )}
          </div>

          <button
            onClick={toggleFavorite}
            aria-label={favorite ? t("resumes.card.unfavorite") : t("resumes.card.favorite")}
            aria-pressed={favorite}
            className={cn(
              "mt-0.5 shrink-0 rounded p-0.5 transition-colors",
              favorite
                ? "text-primary"
                : "text-muted-foreground/40 hover:text-muted-foreground",
            )}
          >
            <StarIcon className={cn("size-3.5", favorite && "fill-primary")} />
          </button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground -mr-2 -mt-1 shrink-0"
                aria-label={t("resumes.card.actions")}
              >
                <MoreVerticalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem asChild>
                <Link href={`/resumes/${id}`}>
                  <PenLineIcon /> {t("common.open")}
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={pending}
                onSelect={() =>
                  startTransition(async () => {
                    const copyId = await duplicateResumeAction(id);
                    toast.success(t("resumes.card.duplicated"));
                    router.push(`/resumes/${copyId}`);
                  })
                }
              >
                <CopyIcon /> {t("resumes.card.duplicate")}
              </DropdownMenuItem>
              <DropdownMenuItem asChild>
                <a href={`/api/resumes/${id}/pdf`}>
                  <DownloadIcon /> {t("resumes.card.downloadPdf")}
                </a>
              </DropdownMenuItem>
              {publicUrl && (
                <DropdownMenuItem onSelect={copyLink}>
                  <Link2Icon /> {t("resumes.card.copyLink")}
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                disabled={pending}
                onSelect={() => {
                  if (confirm(t("resumes.card.confirmDelete", { name }))) {
                    startTransition(async () => {
                      // No redirect: the grid revalidates in place, keeping
                      // the search and sort the person is standing in.
                      await deleteResumeAction(id, false);
                      toast.success(t("resumes.card.deleted"));
                    });
                  }
                }}
              >
                <Trash2Icon /> {t("common.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5">
          <Badge variant="secondary" className="text-[10px] capitalize">
            {templateRow ? templateText(templateRow, t).name : template}
          </Badge>
          <Badge
            variant={pages > 1 ? "warning" : "success"}
            className="text-[10px] tabular-nums"
          >
            {t.n("resumes.card.pages", pages)}
          </Badge>
          {publicUrl && (
            <button
              onClick={copyLink}
              title={
                photoOnPublicPage
                  ? t("resumes.card.liveWithPhoto")
                  : t("resumes.card.liveHint")
              }
              aria-label={t("resumes.card.copyLink")}
            >
              <Badge variant="accent" className="text-[10px]">
                <Link2Icon className="size-2.5" /> {t("resumes.card.live")}
              </Badge>
            </button>
          )}
          {variants > 0 && (
            <Badge variant="outline" className="text-[10px] tabular-nums" title={t("resumes.card.variantsHint")}>
              <GitBranchIcon className="size-2.5" />
              {t.n("resumes.card.variants", variants)}
            </Badge>
          )}
          {applications > 0 && (
            <Link
              href={`/applications?cv=${id}`}
              title={t("resumes.card.applicationsHint")}
            >
              <Badge variant="outline" className="text-[10px] tabular-nums">
                <LinkIcon className="size-2.5" />
                {t.n("resumes.card.applications", applications)}
              </Badge>
            </Link>
          )}
          <span className="text-muted-foreground ml-auto text-[11px]">{updatedLabel}</span>
        </div>

        {/* The track record: what actually came back from the applications
            this document went out with. The one thing a resume tool attached
            to a pipeline can say that a resume tool alone cannot. */}
        {outcomes.sent > 0 && (
          <div
            className="text-muted-foreground mt-2 text-[11px] tabular-nums"
            title={t("resumes.card.outcomesHint")}
          >
            {t.n("resumes.card.sent", outcomes.sent)}
            {" · "}
            {outcomes.interviewed > 0
              ? t.n("resumes.card.interviews", outcomes.interviewed)
              : t("resumes.card.noInterviews")}
            {outcomes.offers > 0 && ` · ${t.n("resumes.card.offers", outcomes.offers)}`}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
