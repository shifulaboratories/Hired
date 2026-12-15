"use client";

import Link from "next/link";
import { ChipInput } from "@/components/chip-input";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  EyeOffIcon,
  MinusIcon,
  MoreVerticalIcon,
  PrinterIcon,
  PaletteIcon,
  PlusIcon,
  Redo2Icon,
  StarIcon,
  Trash2Icon,
  Undo2Icon,
  UserRoundIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ShareButton } from "@/components/resume/share-button";
import { CompareToBase } from "@/components/resume/compare-to-base";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SaveIndicator } from "@/components/save-indicator";
import { StaleNotice } from "@/components/stale-notice";
import { useAutosave } from "@/hooks/use-autosave";
import { useHistory } from "@/hooks/use-history";
import { cn } from "@/lib/utils";
import {
  blankEducation,
  blankExperience,
  blankProject,
  blankSection,
  SECTION_KINDS,
  type ResumeDoc,
  type ResumeSection,
  type SectionKind,
} from "@/lib/resume-schema";
import { RESUME_TEMPLATES, templateTakesPhoto } from "@/lib/resume-templates";
import { PageMeasure } from "@/components/resume/page-measure";
import { DragHandle, SortableList, SortableRow } from "@/components/resume/sortable-list";
import { moveWithin } from "@/lib/resume-reorder";
import { PageBreaks } from "@/components/resume/page-breaks";
import { FitPanel } from "@/components/resume/fit-panel";
import { LintPanel } from "@/components/resume/lint-panel";
import { AtsPanel } from "@/components/resume/ats-panel";
import { TemplateGallery } from "@/components/resume/template-gallery";
import { nextTighterStyle, type PageStyle } from "@/lib/resume-tighten";
import { emptyLayout, pageBox, parsePath, type PageLayout } from "@/lib/resume-pagination";
import { backingFor, type EvidenceSource } from "@/lib/resume-evidence";
import { ResumePaper, type PaperSettings } from "@/components/resume/resume-paper";
import { EvidencePanel, type LinkedApplication } from "@/components/resume/evidence-panel";
import { templateText } from "@/components/resume/template-gallery";
import { Rich, useT } from "@/components/locale";
import type { MessageKey, Translate } from "@/lib/i18n";
import type { CorrespondenceAccess } from "@/components/google/correspondence-card";
import {
  addRoleToResumeAction,
  deleteResumeAction,
  duplicateResumeAction,
  updateResumeAction,
} from "@/server/actions";

/**
 * Everything autosave writes back. `photo` is deliberately not here: the
 * picture is the profile's, not the document's, and round-tripping fifty
 * kilobytes of base64 through every keystroke's save would be absurd. The
 * document only stores whether to show one.
 */
type Meta = Omit<PaperSettings, "photo"> & {
  name: string;
  targetRole: string;
  targetCompany: string;
  notes: string;
  isFavorite: boolean;
  showPhoto: boolean;
};

const ACCENTS = ["#000000", "#B30000", "#0C5B97", "#1f2937", "#6366f1", "#0ea5e9"];

/** A section kind's name in the editor, for a section with no heading yet. */
const SECTION_KIND_KEY = {
  summary: "resumes.kind.summary",
  experience: "resumes.kind.experience",
  education: "resumes.kind.education",
  projects: "resumes.kind.projects",
  skills: "resumes.kind.skills",
  certifications: "resumes.kind.certifications",
  custom: "resumes.kind.custom",
} as const satisfies Record<SectionKind, MessageKey>;

function sectionTitle(section: ResumeSection, t: Translate) {
  return section.heading || t(SECTION_KIND_KEY[section.kind]);
}

export function ResumeEditor({
  id,
  updatedAt,
  doc: initialDoc,
  meta: initialMeta,
  shareUrl,
  badge,
  canRenderPdf,
  base,
  photo,
  siblings,
  applications,
  googleAccess,
  evidence,
  roles,
}: {
  id: string;
  /** The version this page loaded, ISO. Saves are refused once it is stale. */
  updatedAt: string;
  doc: ResumeDoc;
  meta: Meta;
  /**
   * The person's own highlights, for marking a bullet backed or not as it is
   * typed. Sent with the page rather than fetched per keystroke: the answer has
   * to keep up with typing, and a round trip per character would not.
   */
  evidence: EvidenceSource[];
  /** Every job in Me, for pulling one into this document. */
  roles: { id: string; label: string; bullets: number }[];
  /** Every other resume, for saying which one it came from. */
  siblings: { id: string; name: string }[];
  /** The jobs this document was actually sent to. */
  applications: LinkedApplication[];
  /** Whether Gmail and Calendar are connected, for the mail behind those jobs. */
  googleAccess: CorrespondenceAccess;
  /**
   * The resume this one was tailored from, or null. Drives the live
   * compare-to-base view in the toolbar; the diff recomputes as you type.
   */
  base: { id: string; name: string; doc: ResumeDoc } | null;
  /**
   * The owner's headshot, whether or not this document shows it. Held here so
   * the toggle is instant — flipping it repaints the preview rather than
   * waiting for a save and a refetch.
   */
  photo: string;
  /**
   * The public link, or null when unpublished. Deliberately NOT part of `meta`:
   * meta is what autosave writes back through updateResumeAction, and a public
   * URL must never be created or destroyed as a side effect of typing.
   */
  shareUrl: string | null;
  /** The Made with Hired line on the published page, and whether the plan lets it go. */
  badge: { show: boolean; canHide: boolean };
  /** Whether this host has a headless browser to render a PDF with. */
  canRenderPdf: boolean;
}) {
  const router = useRouter();
  const t = useT();
  const [doc, setDoc] = useState(initialDoc);
  const [meta, setMeta] = useState(initialMeta);
  const [zoom, setZoom] = useState(0.78);
  // A phone has no zoom buttons (they are md:flex), so the page there fits the
  // screen's width instead of sitting at 78% and running off the right edge.
  // 816 is 8.5in in CSS pixels; 24 is the preview's padding on a phone.
  useEffect(() => {
    const fit = () => {
      if (window.innerWidth >= 768) return;
      setZoom(Math.max(0.3, +((window.innerWidth - 24) / 816).toFixed(3)));
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, []);
  const [pending, startTransition] = useTransition();

  // The version each save is measured against: the one loaded, then the one
  // every save hands back. An assistant's update_resume in between makes it
  // stale, and the save is refused rather than written over the tailoring.
  const version = useRef(updatedAt);
  const { state, push, flush } = useAutosave<{ doc: ResumeDoc; meta: Meta }>(async (next) => {
    const result = await updateResumeAction(id, { ...next.meta, data: next.doc }, version.current);
    if ("updatedAt" in result) version.current = result.updatedAt;
    return result;
  });

  // One snapshot of the whole editable state per undo step. `apply` is what
  // undo, redo and a toast's Undo all funnel through, so a restored document
  // saves exactly the way a typed one does.
  const apply = useCallback((snapshot: { doc: ResumeDoc; meta: Meta }) => {
    setDoc(snapshot.doc);
    setMeta(snapshot.meta);
    push(snapshot);
  }, [push]);
  const history = useHistory({ doc, meta }, apply);

  /**
   * Every change to the document goes through here.
   *
   * `step` marks a discrete act — a delete, a drag, a toggle — which gets its
   * own undo step even if it lands in the middle of a sentence. Everything else
   * folds into the run of typing around it.
   */
  const commit = (nextDoc: ResumeDoc, nextMeta: Meta = meta, options?: { step?: boolean }) => {
    history.record(options);
    setDoc(nextDoc);
    setMeta(nextMeta);
    push({ doc: nextDoc, meta: nextMeta });
  };

  const setMetaValue = <K extends keyof Meta>(key: K, value: Meta[K]) => {
    const next = { ...meta, [key]: value };
    // Typing a name or a note is text; every other setting is a click, and a
    // click is its own step.
    history.record({ step: key !== "name" && key !== "notes" });
    setMeta(next);
    push({ doc, meta: next });
  };

  /**
   * ⌘Z / Ctrl+Z, but never inside a field.
   *
   * A textarea has its own undo stack and it is the right one while you are
   * typing: pressing undo mid-sentence should take back the sentence, not
   * resurrect the section you deleted a minute ago. So the shortcut only fires
   * when focus is somewhere that has no text of its own — the preview, the
   * toolbar, the page. The buttons work from anywhere.
   */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "z" || !(event.metaKey || event.ctrlKey)) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || target?.isContentEditable) return;
      event.preventDefault();
      if (event.shiftKey) history.redo();
      else history.undo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [history]);

  /**
   * Clicking the preview opens the field that produced what you clicked.
   *
   * The paper already marks every block with the place in the document it came
   * from — `data-rp`, put there so the pagination code could say which entry
   * starts a page — so the picture is already an index into the form. Without
   * this the preview is a read-only picture beside a long scrolling form, and
   * finding the field for the line you are looking at is the editor's most
   * tedious minute.
   *
   * The rail marks its inputs with the same addresses, flattened: the paper
   * distinguishes an education entry from a job because pagination cares,
   * whereas the rail only needs section, entry and bullet.
   */
  const [focus, setFocus] = useState<{ path: string; at: number } | null>(null);

  useEffect(() => {
    if (!focus) return;
    const ref = parsePath(focus.path);
    if (!ref) return;
    const field =
      ref.kind === "header"
        ? "header"
        : ref.kind === "section"
          ? `s${ref.section}`
          : ref.kind === "text"
            ? `s${ref.section}/text`
            : ref.kind === "entry"
              ? `s${ref.section}/e${ref.entry}`
              : `s${ref.section}/e${ref.entry}/b${ref.bullet}`;
    // The card it lives in has to finish opening first, and that is animated.
    // Poll frames rather than guess a delay, and give up rather than hunt
    // forever for a field this document has no input for.
    let frames = 0;
    let raf = 0;
    const find = () => {
      const element = document.querySelector<HTMLElement>(`[data-field="${field}"]`);
      if (element) {
        element.scrollIntoView({ block: "center", behavior: "smooth" });
        element.focus({ preventScroll: true });
        return;
      }
      if (frames++ < 24) raf = requestAnimationFrame(find);
    };
    raf = requestAnimationFrame(find);
    return () => cancelAnimationFrame(raf);
  }, [focus]);

  /** Which section a click in the preview was asking for, if any. */
  const focusedSection = (() => {
    const ref = focus ? parsePath(focus.path) : null;
    return ref && ref.kind !== "header" ? ref.section : null;
  })();

  /**
   * Pull a job in from Me.
   *
   * The server builds and writes the entry — the same code add_role_to_resume
   * runs — and hands back the document it wrote, which then goes through the
   * ordinary commit path so it is one undo step and saves like anything else.
   * Assembling the entry here instead would have been a second answer to "what
   * does adding a job mean", and the two would have drifted.
   */
  const addRoleFromMe = (roleId: string) => {
    startTransition(async () => {
      try {
        const { added, doc: next, updatedAt: written } = await addRoleToResumeAction(id, roleId);
        version.current = written;
        undoable(t("resumes.editor.roleAdded", { role: added.role }));
        commit(next, meta, { step: true });
        const rest = added.available - added.bullets;
        toast.success(
          rest > 0
            ? t("resumes.editor.roleAddedMore", { role: added.role, bullets: added.bullets, rest })
            : `${added.role} — ${t.n("resumes.editor.bullets", added.bullets)}`,
        );
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("resumes.editor.addRoleFailed"));
      }
    });
  };

  /** Snapshot the state as it stands, for a toast that offers to put it back. */
  const undoable = (message: string) => {
    const before = { doc, meta };
    toast.success(message, { action: { label: t("common.undo"), onClick: () => history.restore(before) } });
  };

  // Measured, not estimated: PageMeasure lays the real document out in
  // page-sized columns and reports where the browser breaks it. The old gauge
  // assumed 110 characters a line and never saw the type size, leading or
  // margin, all of which are two clicks away in Design.
  const [layout, setLayout] = useState<PageLayout>(() => emptyLayout(pageBox(initialMeta.pageMargin)));

  // One-page fitting. Each notch is applied, the real measure re-runs, and the
  // effect asks for the next notch until the page count is one or the floor
  // in resume-tighten.ts is reached. One undo step for the whole run: the
  // first notch records the history, the rest ride on it.
  const [fitting, setFitting] = useState(false);
  const tighterThanNow = nextTighterStyle(meta);
  const applyStyle = (style: PageStyle, first: boolean) => {
    if (first) history.record({ step: true });
    const next = { ...meta, ...style };
    setMeta(next);
    push({ doc, meta: next });
  };
  const startFitting = () => {
    const step = nextTighterStyle(meta);
    if (!step) return;
    setFitting(true);
    applyStyle(step, true);
  };
  useEffect(() => {
    if (!fitting) return;
    // A beat for PageMeasure to lay the new style out before it is judged.
    const timer = window.setTimeout(() => {
      if (layout.pages <= 1) {
        setFitting(false);
        toast.success(t("resumes.editor.fitsNow"), {
          description: t("resumes.editor.fitsNowDetail", {
            size: meta.fontSize,
            leading: meta.lineHeight,
            margin: meta.pageMargin,
          }),
        });
        return;
      }
      const step = nextTighterStyle(meta);
      if (!step) {
        setFitting(false);
        toast.message(t("resumes.editor.stillSpills"), {
          description: t("resumes.editor.stillSpillsDetail"),
        });
        return;
      }
      applyStyle(step, false);
    }, 160);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitting, layout, meta.fontSize, meta.lineHeight, meta.pageMargin]);

  // By position, not by id. Ids are healed on parse now, but a section's
  // place in the list is the one address that cannot be blank or repeated,
  // and this is the code that used to edit every section at once.
  const updateSection = (
    index: number,
    patch: Partial<ResumeSection>,
    options?: { step?: boolean },
  ) => {
    commit(
      {
        ...doc,
        sections: doc.sections.map((section, at) =>
          at === index ? { ...section, ...patch } : section,
        ),
      },
      meta,
      options,
    );
  };

  const moveSection = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= doc.sections.length) return;
    commit({ ...doc, sections: moveWithin(doc.sections, index, target) }, meta, { step: true });
  };

  const addSection = (kind: SectionKind) => {
    commit({ ...doc, sections: [...doc.sections, blankSection(kind)] }, meta, { step: true });
  };

  const removeSection = (index: number) => {
    const section = doc.sections[index];
    undoable(t("resumes.editor.sectionRemoved", { heading: sectionTitle(section, t) }));
    commit({ ...doc, sections: doc.sections.filter((_, at) => at !== index) }, meta, {
      step: true,
    });
  };

  return (
    <div className="flex h-[calc(100svh-4rem)] flex-col">
      {state === "conflict" && (
        <div className="shrink-0 px-4 pt-3 md:px-6">
          <StaleNotice what="resume" />
        </div>
      )}
      {/* Toolbar */}
      <div className="glass flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2.5 md:px-6">
        <Button asChild variant="ghost" size="icon-sm" className="text-muted-foreground">
          <Link aria-label={t("resumes.editor.back")} href="/me?tab=resumes">
            <ArrowLeftIcon />
          </Link>
        </Button>

        <Input
          value={meta.name}
          onChange={(event) => setMetaValue("name", event.target.value)}
          aria-label={t("resumes.editor.name")}
          className="h-9 w-auto min-w-[10rem] max-w-[22rem] border-0 bg-transparent px-1 text-base font-semibold shadow-none focus-visible:ring-0 inline-edit md:h-8 md:text-sm"
        />

        <SaveIndicator state={state} />

        <div className="flex items-center">
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            disabled={!history.canUndo}
            onClick={() => history.undo()}
            aria-label={t("common.undo")}
            title={`${t("common.undo")} (⌘Z)`}
          >
            <Undo2Icon />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            disabled={!history.canRedo}
            onClick={() => history.redo()}
            aria-label={t("resumes.editor.redo")}
            title={`${t("resumes.editor.redo")} (⇧⌘Z)`}
          >
            <Redo2Icon />
          </Button>
        </div>

        {/* The page count is where "how do I cut this down" gets asked, so it
            is also where it gets answered. */}
        <FitPanel
          doc={doc}
          layout={layout}
          onChange={(next, message) => {
            undoable(message);
            commit(next, meta, { step: true });
          }}
          onTighten={tighterThanNow ? startFitting : null}
          tightening={fitting}
        />

        {/* The other half of "is this ready to send": what a reader trips
            over, with no posting needed. */}
        <LintPanel doc={doc} pages={layout.pages} />

        {/* Will a tracking system read it: the template's verdict live, the
            real PDF on request. */}
        <AtsPanel
          resumeId={id}
          template={meta.template}
          version={`${meta.template}:${meta.fontSize}:${meta.lineHeight}:${meta.pageMargin}:${JSON.stringify(doc)}`}
          beforeRun={flush}
        />

        {base && <CompareToBase base={base} doc={doc} />}

        <div className="ml-auto flex items-center gap-1.5">
          {/* What this document is against what it came from, what backs each
              claim, and where it was sent. Reads saved data, so the autosave
              is flushed first. */}
          <EvidencePanel
            resumeId={id}
            base={base ? { id: base.id, name: base.name } : null}
            siblings={siblings}
            applications={applications}
            googleAccess={googleAccess}
            onOpen={flush}
          />

          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => setMetaValue("isFavorite", !meta.isFavorite)}
            aria-label={t("resumes.card.favorite")}
          >
            <StarIcon className={cn(meta.isFavorite && "fill-primary text-primary")} />
          </Button>

          <DesignPopover
            meta={meta}
            onChange={setMetaValue}
            hasPhoto={Boolean(photo)}
            doc={doc}
            photo={meta.showPhoto ? photo : ""}
          />

          <div className="hidden items-center gap-1 md:flex">
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setZoom((z) => Math.max(0.4, +(z - 0.08).toFixed(2)))}
              aria-label={t("resumes.editor.zoomOut")}
            >
              <MinusIcon />
            </Button>
            <span className="text-muted-foreground w-9 text-center text-xs tabular-nums">
              {Math.round(zoom * 100)}%
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={() => setZoom((z) => Math.min(1.4, +(z + 0.08).toFixed(2)))}
              aria-label={t("resumes.editor.zoomIn")}
            >
              <PlusIcon />
            </Button>
          </div>

          <ShareButton id={id} initialUrl={shareUrl} badge={badge} />

          {/* Server-rendered where the host can, the browser's own print
              dialog where it cannot — decided here rather than by letting them
              press it and find out. The route does answer with a sentence, but
              it answers in the same tab: pressing PDF on a host with no
              Chromium replaced the editor they were working in with a page of
              raw text and no way back but the Back button. */}
          {canRenderPdf ? (
            <Button asChild variant="default" size="sm">
              <a href={`/api/resumes/${id}/pdf`}>
                <DownloadIcon /> PDF
              </a>
            </Button>
          ) : (
            <Button asChild variant="default" size="sm">
              <a href={`/print/${id}`} target="_blank" rel="noreferrer">
                <PrinterIcon /> {t("resumes.print.saveAsPdf")}
              </a>
            </Button>
          )}

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button aria-label={t("resumes.editor.more")} variant="ghost" size="icon-sm">
                <MoreVerticalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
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
                <a href={`/print/${id}`} target="_blank" rel="noreferrer">
                  <PrinterIcon /> {t("resumes.editor.printView")}
                </a>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                variant="destructive"
                onSelect={() => {
                  if (confirm(t("resumes.card.confirmDelete", { name: meta.name }))) {
                    void deleteResumeAction(id);
                  }
                }}
              >
                <Trash2Icon /> {t("common.delete")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Split pane */}
      <div className="grid grid-cols-1 min-h-0 flex-1 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <div className="min-h-0 overflow-y-auto border-r px-4 py-5 md:px-5">
          <div className="space-y-5">
            <TargetCard meta={meta} onChange={setMetaValue} />

            <HeaderCard
              doc={doc}
              onChange={(header) => commit({ ...doc, header })}
              openSignal={focus && parsePath(focus.path)?.kind === "header" ? focus.at : undefined}
            />

            <SortableList
              className="space-y-3"
              ids={doc.sections.map((section) => section.id)}
              onReorder={(from, to) =>
                commit({ ...doc, sections: moveWithin(doc.sections, from, to) }, meta, {
                  step: true,
                })
              }
            >
              {doc.sections.map((section, index) => (
                <SortableRow
                  key={section.id}
                  id={section.id}
                  label={t("resumes.editor.reorder", { name: sectionTitle(section, t) })}
                >
                  <SectionCard
                    section={section}
                    index={index}
                    total={doc.sections.length}
                    focus={focusedSection === index ? focus : null}
                    evidence={evidence}
                    roles={roles}
                    onAddRole={addRoleFromMe}
                    addingRole={pending}
                    onChange={(patch, options) => updateSection(index, patch, options)}
                    onMove={(direction) => moveSection(index, direction)}
                    onRemove={() => removeSection(index)}
                    onUndoable={undoable}
                  />
                </SortableRow>
              ))}
            </SortableList>

            <AddSectionMenu onAdd={addSection} existing={doc.sections.map((s) => s.kind)} />

            <div className="space-y-1.5 pt-2">
              <Label>{t("resumes.editor.notes")}</Label>
              <Textarea
                value={meta.notes}
                onChange={(event) => setMetaValue("notes", event.target.value)}
                placeholder={t("resumes.editor.notesPlaceholder")}
                className="min-h-20"
              />
            </div>
          </div>
        </div>

        {/* Preview */}
        <div className="bg-muted/40 min-h-0 overflow-auto p-3 md:p-6">
          <motion.div
            className="mx-auto origin-top"
            style={{ width: `calc(8.5in * ${zoom})` }}
            animate={{ scale: 1 }}
          >
            <div
              className="rp-pick relative origin-top-left shadow-2xl"
              style={{ transform: `scale(${zoom})`, width: "8.5in" }}
              onClick={(event) => {
                const block = (event.target as HTMLElement).closest("[data-rp]");
                const path = block?.getAttribute("data-rp");
                if (path) setFocus({ path, at: Date.now() });
              }}
            >
              <ResumePaper doc={doc} settings={{ ...meta, photo: meta.showPhoto ? photo : "" }} />
              {/* Inside the scaled box on purpose: the lines are positioned in
                  the paper's own pixels, so they scale with it and need no
                  arithmetic against the zoom. */}
              <PageBreaks layout={layout} />
            </div>
          </motion.div>
        </div>
      </div>

      <PageMeasure
        doc={doc}
        settings={{ ...meta, photo: meta.showPhoto ? photo : "" }}
        onLayout={setLayout}
      />
    </div>
  );
}

// ---------------------------------------------------------------------------

function TargetCard({
  meta,
  onChange,
}: {
  meta: Meta;
  onChange: <K extends keyof Meta>(key: K, value: Meta[K]) => void;
}) {
  const t = useT();
  return (
    <div className="grid grid-cols-2 gap-2">
      <div className="space-y-1.5">
        <Label>{t("resumes.new.targetRole")}</Label>
        <Input
          value={meta.targetRole}
          onChange={(event) => onChange("targetRole", event.target.value)}
          placeholder={t("resumes.new.targetRolePlaceholder")}
        />
      </div>
      <div className="space-y-1.5">
        <Label>{t("resumes.new.targetCompany")}</Label>
        <Input
          value={meta.targetCompany}
          onChange={(event) => onChange("targetCompany", event.target.value)}
          placeholder="Stripe"
        />
      </div>
    </div>
  );
}

function HeaderCard({
  doc,
  onChange,
  openSignal,
}: {
  doc: ResumeDoc;
  onChange: (header: ResumeDoc["header"]) => void;
  openSignal?: number;
}) {
  const t = useT();
  const { header } = doc;
  const set = (patch: Partial<ResumeDoc["header"]>) => onChange({ ...header, ...patch });

  return (
    <Collapsible title={t("resumes.compare.header")} defaultOpen openSignal={openSignal}>
      <div className="space-y-2.5">
        <Input
          data-field="header"
          value={header.name}
          onChange={(event) => set({ name: event.target.value })}
          placeholder={t("resumes.editor.fullName")}
          aria-label={t("resumes.editor.fullName")}
        />
        <Input
          value={header.title}
          onChange={(event) => set({ title: event.target.value })}
          placeholder={t("resumes.editor.headline")}
          aria-label={t("resumes.editor.headline")}
        />
        <div className="grid grid-cols-2 gap-2">
          <Input
            value={header.email}
            onChange={(event) => set({ email: event.target.value })}
            placeholder={t("resumes.editor.email")}
          aria-label={t("resumes.editor.email")}
          />
          <Input
            value={header.phone}
            onChange={(event) => set({ phone: event.target.value })}
            placeholder={t("resumes.editor.phone")}
          aria-label={t("resumes.editor.phone")}
          />
        </div>
        <Input
          value={header.location}
          onChange={(event) => set({ location: event.target.value })}
          placeholder={t("resumes.editor.location")}
          aria-label={t("resumes.editor.location")}
        />

        <div className="space-y-2">
          {header.links.map((link, index) => (
            <div key={index} className="flex gap-2">
              <Input
                value={link.label}
                onChange={(event) => {
                  const links = [...header.links];
                  links[index] = { ...link, label: event.target.value };
                  set({ links });
                }}
                placeholder={t("resumes.editor.linkLabel")}
                aria-label={t("resumes.editor.linkLabelAria")}
                className="w-28"
              />
              <Input
                value={link.url}
                onChange={(event) => {
                  const links = [...header.links];
                  links[index] = { ...link, url: event.target.value };
                  set({ links });
                }}
                placeholder="https://…"
                aria-label={t("resumes.editor.linkUrl")}
              />
              <Button aria-label={t("resumes.editor.removeLink")}
                variant="ghost"
                size="icon"
                className="text-muted-foreground hover:text-destructive shrink-0"
                onClick={() => set({ links: header.links.filter((_, i) => i !== index) })}
              >
                <Trash2Icon />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            onClick={() => set({ links: [...header.links, { label: "", url: "" }] })}
          >
            <PlusIcon /> {t("resumes.editor.addLink")}
          </Button>
        </div>
      </div>
    </Collapsible>
  );
}

function SectionCard({
  section,
  index,
  total,
  onChange,
  onMove,
  onRemove,
  onUndoable,
  focus,
  evidence,
  roles,
  onAddRole,
  addingRole,
}: {
  section: ResumeSection;
  index: number;
  total: number;
  onChange: (patch: Partial<ResumeSection>, options?: { step?: boolean }) => void;
  /** Announce something that just got thrown away, with a way back. */
  onUndoable: (message: string) => void;
  onMove: (direction: -1 | 1) => void;
  onRemove: () => void;
  /** A click in the preview that landed inside this section, or null. */
  focus: { path: string; at: number } | null;
  /** The person's own material, for marking this section's bullets. */
  evidence: EvidenceSource[];
  /** Every job in Me, and the way to pull one in. */
  roles: { id: string; label: string; bullets: number }[];
  onAddRole: (roleId: string) => void;
  addingRole: boolean;
}) {
  // The rail addresses its own inputs the way the paper addresses its blocks,
  // flattened: every entry kind is "e" here, because a form field does not
  // care whether it is a job or a degree.
  const t = useT();
  const at = `s${index}`;
  const ref = focus ? parsePath(focus.path) : null;
  const openEntry = ref && (ref.kind === "entry" || ref.kind === "bullet") ? ref.entry : null;

  return (
    <Collapsible
      title={sectionTitle(section, t)}
      dimmed={!section.visible}
      badge={countLabel(section)}
      openSignal={focus?.at}
      controls={
        <>
          <DragHandle className="mr-0.5 size-7" />
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => onChange({ visible: !section.visible }, { step: true })}
            aria-label={t("resumes.editor.toggleVisibility")}
          >
            {section.visible ? <EyeIcon /> : <EyeOffIcon />}
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={index === 0}
            onClick={() => onMove(-1)}
            aria-label={t("resumes.editor.moveUp")}
          >
            <ChevronUpIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={index === total - 1}
            onClick={() => onMove(1)}
            aria-label={t("resumes.editor.moveDown")}
          >
            <ChevronDownIcon />
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex gap-2">
          <Input
            data-field={at}
            value={section.heading}
            onChange={(event) => onChange({ heading: event.target.value })}
            placeholder={t("resumes.editor.sectionHeading")}
          />
          <Button
            variant="ghost"
            size="icon"
            className="text-muted-foreground hover:text-destructive shrink-0"
            onClick={onRemove}
            aria-label={t("resumes.editor.removeSection")}
          >
            <Trash2Icon />
          </Button>
        </div>

        {section.kind === "summary" && (
          <Textarea
            data-field={`${at}/text`}
            value={section.text}
            onChange={(event) => onChange({ text: event.target.value })}
            placeholder={t("resumes.editor.summaryPlaceholder")}
            className="min-h-24"
          />
        )}

        {section.kind === "experience" && (
          <ItemList
            items={section.experience}
            path={at}
            openIndex={openEntry}
            openSignal={focus?.at}
            onAdd={() =>
              onChange({ experience: [...section.experience, blankExperience()] }, { step: true })
            }
            addLabel={t("resumes.editor.addJob")}
            addExtra={
              <AddRoleFromMe
                roles={roles}
                used={
                  new Set(
                    section.experience.map((item) => item.roleId).filter(Boolean) as string[],
                  )
                }
                onAdd={onAddRole}
                pending={addingRole}
              />
            }
            onRemove={(i) => {
              const item = section.experience[i];
              onUndoable(t("resumes.editor.removed", { name: item.title || item.company || t("resumes.editor.thatRole") }));
              onChange(
                { experience: section.experience.filter((_, index) => index !== i) },
                { step: true },
              );
            }}
            onMove={(i, dir) =>
              onChange({ experience: moveWithin(section.experience, i, i + dir) }, { step: true })
            }
            onReorderTo={(from_, to) =>
              onChange({ experience: moveWithin(section.experience, from_, to) }, { step: true })
            }
            renderTitle={(item) => item.title || item.company || t("resumes.editor.newRole")}
            render={(item, i) => {
              const set = (patch: Partial<typeof item>, options?: { step?: boolean }) => {
                const experience = [...section.experience];
                experience[i] = { ...item, ...patch };
                onChange({ experience }, options);
              };
              return (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      data-field={`${at}/e${i}`}
                      value={item.title}
                      onChange={(event) => set({ title: event.target.value })}
                      placeholder={t("resumes.editor.title")}
                    />
                    <Input
                      value={item.company}
                      onChange={(event) => set({ company: event.target.value })}
                      placeholder={t("resumes.editor.company")}
                    />
                    <Input
                      value={item.location}
                      onChange={(event) => set({ location: event.target.value })}
                      placeholder={t("resumes.editor.location")}
                    />
                    <label className="flex items-center gap-2 px-1 text-[13px]">
                      <input
                        type="checkbox"
                        checked={item.isCurrent}
                        onChange={(event) => set({ isCurrent: event.target.checked })}
                        className="accent-[var(--primary)]"
                      />
                      {t("resumes.editor.current")}
                    </label>
                    <Input
                      type="month"
                      value={item.startDate}
                      onChange={(event) => set({ startDate: event.target.value })}
                    />
                    <Input
                      type="month"
                      value={item.endDate}
                      disabled={item.isCurrent}
                      onChange={(event) => set({ endDate: event.target.value })}
                    />
                  </div>
                  <Textarea
                    value={item.summary}
                    onChange={(event) => set({ summary: event.target.value })}
                    placeholder={t("resumes.editor.scopeLine")}
                    className="min-h-14"
                  />
                  <BulletEditor
                    bullets={item.bullets}
                    path={`${at}/e${i}`}
                    evidence={evidence}
                    roleId={item.roleId}
                    onChange={(bullets, options) => set({ bullets }, options)}
                  />
                </div>
              );
            }}
          />
        )}

        {section.kind === "education" && (
          <ItemList
            items={section.education}
            path={at}
            openIndex={openEntry}
            openSignal={focus?.at}
            onAdd={() =>
              onChange({ education: [...section.education, blankEducation()] }, { step: true })
            }
            addLabel={t("resumes.editor.addSchool")}
            onRemove={(i) => {
              const item = section.education[i];
              onUndoable(t("resumes.editor.removed", { name: item.school || t("resumes.editor.thatEntry") }));
              onChange(
                { education: section.education.filter((_, index) => index !== i) },
                { step: true },
              );
            }}
            onMove={(i, dir) =>
              onChange({ education: moveWithin(section.education, i, i + dir) }, { step: true })
            }
            onReorderTo={(from_, to) =>
              onChange({ education: moveWithin(section.education, from_, to) }, { step: true })
            }
            renderTitle={(item) => item.school || t("resumes.editor.newEntry")}
            render={(item, i) => {
              const set = (patch: Partial<typeof item>, options?: { step?: boolean }) => {
                const education = [...section.education];
                education[i] = { ...item, ...patch };
                onChange({ education }, options);
              };
              return (
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    data-field={`${at}/e${i}`}
                    value={item.school}
                    onChange={(event) => set({ school: event.target.value })}
                    placeholder={t("resumes.editor.school")}
                    className="col-span-2"
                  />
                  <Input
                    value={item.degree}
                    onChange={(event) => set({ degree: event.target.value })}
                    placeholder={t("resumes.editor.degree")}
                  />
                  <Input
                    value={item.field}
                    onChange={(event) => set({ field: event.target.value })}
                    placeholder={t("resumes.editor.field")}
                  />
                  <Input
                    type="month"
                    value={item.startDate}
                    onChange={(event) => set({ startDate: event.target.value })}
                  />
                  <Input
                    type="month"
                    value={item.endDate}
                    onChange={(event) => set({ endDate: event.target.value })}
                  />
                  <div className="col-span-2">
                    <BulletEditor
                      bullets={item.details}
                      path={`${at}/e${i}`}
                      onChange={(details, options) => set({ details }, options)}
                      placeholder={t("resumes.editor.honours")}
                    />
                  </div>
                </div>
              );
            }}
          />
        )}

        {section.kind === "projects" && (
          <ItemList
            items={section.projects}
            path={at}
            openIndex={openEntry}
            openSignal={focus?.at}
            onAdd={() =>
              onChange({ projects: [...section.projects, blankProject()] }, { step: true })
            }
            addLabel={t("resumes.editor.addProject")}
            onRemove={(i) => {
              const item = section.projects[i];
              onUndoable(t("resumes.editor.removed", { name: item.name || t("resumes.editor.thatProject") }));
              onChange(
                { projects: section.projects.filter((_, index) => index !== i) },
                { step: true },
              );
            }}
            onMove={(i, dir) =>
              onChange({ projects: moveWithin(section.projects, i, i + dir) }, { step: true })
            }
            onReorderTo={(from_, to) =>
              onChange({ projects: moveWithin(section.projects, from_, to) }, { step: true })
            }
            renderTitle={(item) => item.name || t("resumes.editor.newProject")}
            render={(item, i) => {
              const set = (patch: Partial<typeof item>, options?: { step?: boolean }) => {
                const projects = [...section.projects];
                projects[i] = { ...item, ...patch };
                onChange({ projects }, options);
              };
              return (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      data-field={`${at}/e${i}`}
                      value={item.name}
                      onChange={(event) => set({ name: event.target.value })}
                      placeholder={t("resumes.new.name")}
                    />
                    <Input
                      value={item.role}
                      onChange={(event) => set({ role: event.target.value })}
                      placeholder={t("resumes.editor.yourRole")}
                    />
                  </div>
                  <Input
                    value={item.url}
                    onChange={(event) => set({ url: event.target.value })}
                    placeholder="https://…"
                  />
                  <Textarea
                    value={item.description}
                    onChange={(event) => set({ description: event.target.value })}
                    placeholder={t("resumes.editor.projectLine")}
                    className="min-h-14"
                  />
                  <BulletEditor
                    bullets={item.bullets}
                    path={`${at}/e${i}`}
                    onChange={(bullets, options) => set({ bullets }, options)}
                  />
                </div>
              );
            }}
          />
        )}

        {section.kind === "skills" && (
          <div className="space-y-2">
            {section.skills.map((group, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  data-field={`${at}/e${i}`}
                  value={group.name}
                  onChange={(event) => {
                    const skills = [...section.skills];
                    skills[i] = { ...group, name: event.target.value };
                    onChange({ skills });
                  }}
                  placeholder={t("resumes.editor.group")}
                  className="w-32 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <ChipInput
                    noun="skill"
                    values={group.skills}
                    onChange={(next) => {
                      const skills = [...section.skills];
                      skills[i] = { ...group, skills: next };
                      onChange({ skills });
                    }}
                    placeholder={t("resumes.editor.skillsPlaceholder")}
                  />
                </div>
                <Button aria-label={t("resumes.editor.removeGroup")}
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() =>
                    onChange(
                      { skills: section.skills.filter((_, index) => index !== i) },
                      { step: true },
                    )
                  }
                >
                  <Trash2Icon />
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onChange({ skills: [...section.skills, { name: "", skills: [] }] }, { step: true })
              }
            >
              <PlusIcon /> {t("resumes.editor.addGroup")}
            </Button>
          </div>
        )}

        {section.kind === "certifications" && (
          <div className="space-y-2">
            {section.certifications.map((cert, i) => (
              <div key={i} className="flex gap-2">
                <Input
                  data-field={`${at}/e${i}`}
                  value={cert.name}
                  onChange={(event) => {
                    const certifications = [...section.certifications];
                    certifications[i] = { ...cert, name: event.target.value };
                    onChange({ certifications });
                  }}
                  placeholder={t("resumes.new.name")}
                />
                <Input
                  value={cert.issuer}
                  onChange={(event) => {
                    const certifications = [...section.certifications];
                    certifications[i] = { ...cert, issuer: event.target.value };
                    onChange({ certifications });
                  }}
                  placeholder={t("resumes.editor.issuer")}
                  className="w-28"
                />
                <Input
                  value={cert.date}
                  onChange={(event) => {
                    const certifications = [...section.certifications];
                    certifications[i] = { ...cert, date: event.target.value };
                    onChange({ certifications });
                  }}
                  placeholder="2024"
                  className="w-20"
                />
                <Button aria-label={t("resumes.editor.removeCert")}
                  variant="ghost"
                  size="icon"
                  className="text-muted-foreground hover:text-destructive shrink-0"
                  onClick={() =>
                    onChange(
                      {
                        certifications: section.certifications.filter((_, index) => index !== i),
                      },
                      { step: true },
                    )
                  }
                >
                  <Trash2Icon />
                </Button>
              </div>
            ))}
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                onChange(
                  {
                    certifications: [...section.certifications, { name: "", issuer: "", date: "" }],
                  },
                  { step: true },
                )
              }
            >
              <PlusIcon /> {t("resumes.editor.addCert")}
            </Button>
          </div>
        )}

        {section.kind === "custom" && (
          <ItemList
            items={section.items}
            path={at}
            openIndex={openEntry}
            openSignal={focus?.at}
            onAdd={() =>
              onChange(
                {
                  items: [...section.items, { title: "", subtitle: "", meta: "", bullets: [""] }],
                },
                { step: true },
              )
            }
            addLabel={t("resumes.editor.addItem")}
            onRemove={(i) => {
              const item = section.items[i];
              onUndoable(t("resumes.editor.removed", { name: item.title || t("resumes.editor.thatItem") }));
              onChange({ items: section.items.filter((_, index) => index !== i) }, { step: true });
            }}
            onMove={(i, dir) =>
              onChange({ items: moveWithin(section.items, i, i + dir) }, { step: true })
            }
            onReorderTo={(from_, to) =>
              onChange({ items: moveWithin(section.items, from_, to) }, { step: true })
            }
            renderTitle={(item) => item.title || t("resumes.editor.newItem")}
            render={(item, i) => {
              const set = (patch: Partial<typeof item>, options?: { step?: boolean }) => {
                const items = [...section.items];
                items[i] = { ...item, ...patch };
                onChange({ items }, options);
              };
              return (
                <div className="space-y-2">
                  <Input
                    data-field={`${at}/e${i}`}
                    value={item.title}
                    onChange={(event) => set({ title: event.target.value })}
                    placeholder={t("resumes.editor.title")}
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={item.subtitle}
                      onChange={(event) => set({ subtitle: event.target.value })}
                      placeholder={t("resumes.editor.subtitle")}
                    />
                    <Input
                      value={item.meta}
                      onChange={(event) => set({ meta: event.target.value })}
                      placeholder={t("resumes.editor.meta")}
                    />
                  </div>
                  <BulletEditor
                    bullets={item.bullets}
                    path={`${at}/e${i}`}
                    onChange={(bullets, options) => set({ bullets }, options)}
                  />
                </div>
              );
            }}
          />
        )}
      </div>
    </Collapsible>
  );
}

function BulletEditor({
  bullets,
  onChange,
  path,
  evidence,
  roleId,
  placeholder,
}: {
  bullets: string[];
  /** `step` marks an edit that is its own undo step rather than typing. */
  onChange: (bullets: string[], options?: { step?: boolean }) => void;
  /** This list's address, e.g. "s1/e0" — each row extends it with /bN. */
  path?: string;
  /**
   * The person's own material. Given only where the question makes sense: a
   * job's bullets are claims that should trace back to something they wrote. A
   * line of education detail is not a claim of that kind, and marking it
   * unbacked would be noise pretending to be a finding.
   */
  evidence?: EvidenceSource[];
  roleId?: string;
  placeholder?: string;
}) {
  const t = useT();
  return (
    <SortableList
      className="space-y-1.5"
      ids={bullets.map((_, index) => `bullet-${index}`)}
      onReorder={(from, to) => onChange(moveWithin(bullets, from, to), { step: true })}
    >
      {bullets.map((bullet, index) => (
        <SortableRow
          key={index}
          id={`bullet-${index}`}
          label={t("resumes.editor.reorderBullet", { number: index + 1 })}
          className="flex items-start gap-1.5"
        >
          <DragHandle className="mt-1.5 size-6" />
          <BulletBacking bullet={bullet} evidence={evidence} roleId={roleId} />
          <Textarea
            data-field={path ? `${path}/b${index}` : undefined}
            value={bullet}
            onChange={(event) => {
              const next = [...bullets];
              next[index] = event.target.value;
              onChange(next);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                const next = [...bullets];
                next.splice(index + 1, 0, "");
                onChange(next, { step: true });
              }
              if (event.key === "Backspace" && bullet === "" && bullets.length > 1) {
                event.preventDefault();
                onChange(bullets.filter((_, i) => i !== index), { step: true });
              }
            }}
            placeholder={placeholder ?? t("resumes.editor.bulletPlaceholder")}
            className="min-h-0 py-1.5 text-[13px]"
            rows={1}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground hover:text-destructive mt-0.5 shrink-0"
            onClick={() =>
              onChange(
                bullets.filter((_, i) => i !== index),
                { step: true },
              )
            }
            aria-label={t("resumes.editor.removeBullet")}
          >
            <Trash2Icon />
          </Button>
        </SortableRow>
      ))}
      <Button variant="ghost" size="xs" onClick={() => onChange([...bullets, ""], { step: true })}>
        <PlusIcon /> {t("resumes.editor.bullet")}
      </Button>
    </SortableList>
  );
}

/**
 * Whether anything of the person's own stands behind this bullet.
 *
 * Hollow means nothing in Me matches — not that the bullet is false, but that
 * the material behind it is missing, which is the thing worth fixing before an
 * interview asks about it. It is word overlap, not proof, and the title says
 * what it found rather than pronouncing on the claim.
 *
 * Recomputed as you type, which is affordable because the matcher is word
 * overlap over a few hundred short strings and nothing here touches the
 * network.
 */
function BulletBacking({
  bullet,
  evidence,
  roleId,
}: {
  bullet: string;
  evidence?: EvidenceSource[];
  roleId?: string;
}) {
  const t = useT();
  const backing = useMemo(
    () => (evidence ? backingFor(bullet, evidence, roleId) : null),
    [bullet, evidence, roleId],
  );
  // Nothing to check against, or an empty line: no mark, and no gap either.
  if (!backing || !bullet.trim()) return <span className="mt-2.5 size-1.5 shrink-0" />;
  const backed = backing.sources.length > 0;
  const label = backed
    ? backing.sources.length > 1
      ? t("resumes.editor.backedMore", { text: backing.sources[0].text, more: backing.sources.length - 1 })
      : t("resumes.editor.backed", { text: backing.sources[0].text })
    : t("resumes.editor.unbacked");
  return (
    <span
      title={label}
      aria-label={label}
      className={cn(
        "mt-2.5 size-1.5 shrink-0 rounded-full",
        backed ? "bg-[var(--success)]" : "ring-[1.5px] ring-[var(--warning)] ring-inset",
      )}
    />
  );
}

function ItemList<T>({
  items,
  render,
  renderTitle,
  onAdd,
  onRemove,
  onMove,
  onReorderTo,
  addLabel,
  addExtra,
  path,
  openIndex,
  openSignal,
}: {
  items: T[];
  render: (item: T, index: number) => React.ReactNode;
  renderTitle: (item: T) => string;
  onAdd: () => void;
  onRemove: (index: number) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  /** A drag landed: this entry moved to that position. */
  onReorderTo: (from: number, to: number) => void;
  addLabel: string;
  /** Rendered beside the add button — where a job comes in from Me. */
  addExtra?: React.ReactNode;
  /** This list's address in the document, e.g. "s2". Rows extend it. */
  path: string;
  /** Which row a click in the preview asked for, or null. */
  openIndex: number | null;
  openSignal?: number;
}) {
  const t = useT();
  return (
    <div className="space-y-2">
      <SortableList
        className="space-y-2"
        ids={items.map((_, index) => `row-${index}`)}
        onReorder={onReorderTo}
      >
      {items.map((item, index) => (
        <SortableRow key={index} id={`row-${index}`} label={t("resumes.editor.reorder", { name: renderTitle(item) })}>
        <Collapsible
          title={renderTitle(item)}
          nested
          openSignal={openIndex === index ? openSignal : undefined}
          controls={
            <>
              <DragHandle className="mr-0.5 size-7" />
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={index === 0}
                onClick={() => onMove(index, -1)}
                aria-label={t("resumes.editor.moveUp")}
              >
                <ChevronUpIcon />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                disabled={index === items.length - 1}
                onClick={() => onMove(index, 1)}
                aria-label={t("resumes.editor.moveDown")}
              >
                <ChevronDownIcon />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                className="text-muted-foreground hover:text-destructive"
                onClick={() => onRemove(index)}
                aria-label={t("common.remove")}
              >
                <Trash2Icon />
              </Button>
            </>
          }
        >
          {render(item, index)}
        </Collapsible>
        </SortableRow>
      ))}
      </SortableList>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" onClick={onAdd}>
          <PlusIcon /> {addLabel}
        </Button>
        {addExtra}
      </div>
    </div>
  );
}

/**
 * Bring a job in from Me.
 *
 * The material is already on file; typing it again into a blank entry is the
 * kind of work this product exists to remove. The entry it produces keeps a
 * link back to the role, which is what lets each bullet say whose material
 * stands behind it.
 *
 * The write goes through the server rather than being assembled here, because
 * add_role_to_resume is the same operation over MCP and there is one
 * implementation of what "add this job" means. What comes back is the document
 * the server actually wrote, which then goes through commit() like every other
 * change — so it saves once, and undo takes it back.
 */
function AddRoleFromMe({
  roles,
  used,
  onAdd,
  pending,
}: {
  roles: { id: string; label: string; bullets: number }[];
  /** Role ids already in this document — offering them again is a dead end. */
  used: Set<string>;
  onAdd: (roleId: string) => void;
  pending: boolean;
}) {
  const t = useT();
  const available = roles.filter((role) => !used.has(role.id));
  if (roles.length === 0) return null;
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="sm" disabled={pending}>
          <UserRoundIcon /> {t("resumes.editor.fromMe")}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-1.5">
        {available.length === 0 ? (
          <p className="text-muted-foreground px-2 py-3 text-[13px]">
            {t("resumes.editor.allRolesIn")}
          </p>
        ) : (
          <div className="max-h-72 space-y-0.5 overflow-y-auto">
            {available.map((role) => (
              <button
                key={role.id}
                onClick={() => onAdd(role.id)}
                className="hover:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px]"
              >
                <span className="min-w-0 flex-1 truncate">{role.label}</span>
                <span className="text-faint shrink-0 text-[11px] tabular-nums">
                  {t.n("resumes.editor.bullets", role.bullets)}
                </span>
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function Collapsible({
  title,
  children,
  controls,
  badge,
  defaultOpen = false,
  nested = false,
  dimmed = false,
  openSignal,
}: {
  title: string;
  children: React.ReactNode;
  controls?: React.ReactNode;
  badge?: string;
  defaultOpen?: boolean;
  nested?: boolean;
  dimmed?: boolean;
  /**
   * Bumped when something outside asks this card to open — clicking the thing
   * it edits in the preview. A changing number rather than a boolean, so
   * asking twice for the same card works after you close it by hand.
   */
  openSignal?: number;
}) {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (openSignal) setOpen(true);
  }, [openSignal]);

  return (
    <div
      className={cn(
        "rounded-xl border transition-colors",
        nested ? "bg-background/40" : "bg-card",
        dimmed && "opacity-55",
      )}
    >
      <div className="flex items-center gap-1 px-2 py-1.5">
        <button
          onClick={() => setOpen((value) => !value)}
          className="flex min-w-0 flex-1 items-center gap-1.5 px-1 py-1 text-left"
        >
          <ChevronDownIcon
            className={cn(
              "text-muted-foreground size-3.5 shrink-0 transition-transform",
              !open && "-rotate-90",
            )}
          />
          <span className="truncate text-[13px] font-medium capitalize">{title}</span>
          {badge && (
            <span className="text-muted-foreground shrink-0 text-[11px] tabular-nums">{badge}</span>
          )}
        </button>
        <div className="flex shrink-0 items-center">{controls}</div>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="overflow-hidden"
          >
            <div className="px-3 pt-1 pb-3">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function AddSectionMenu({
  onAdd,
  existing,
}: {
  onAdd: (kind: SectionKind) => void;
  existing: SectionKind[];
}) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="w-full">
          <PlusIcon /> {t("resumes.editor.addSection")}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {SECTION_KINDS.map((kind) => (
          <DropdownMenuItem key={kind} onSelect={() => onAdd(kind)}>
            {t(SECTION_KIND_KEY[kind])}
            {existing.includes(kind) && kind !== "custom" && (
              <span className="text-muted-foreground ml-auto text-[11px]">{t("resumes.editor.kindAdded")}</span>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DesignPopover({
  meta,
  onChange,
  hasPhoto,
  doc,
  photo,
}: {
  meta: Meta;
  onChange: <K extends keyof Meta>(key: K, value: Meta[K]) => void;
  hasPhoto: boolean;
  doc: ResumeDoc;
  photo: string;
}) {
  // Harvard is a format, not a style: it does not take a photo, so the switch
  // says so rather than doing nothing when flipped. Neither does the plain ATS
  // one, for the same reason — and the catalogue is where that list lives now.
  const t = useT();
  const takesPhoto = templateTakesPhoto(meta.template);
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="ghost" size="icon-sm" aria-label={t("resumes.design.title")}>
          <PaletteIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-4">
        <div className="space-y-1.5">
          <Label>{t("resumes.new.template")}</Label>
          <Select value={meta.template} onValueChange={(value) => onChange("template", value)}>
            <SelectTrigger size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RESUME_TEMPLATES.map((template) => (
                <SelectItem key={template.key} value={template.key}>
                  {templateText(template, t).name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <TemplateGallery
            doc={doc}
            settings={{ ...meta, photo }}
            onPick={(template) => onChange("template", template)}
          />
        </div>

        <div className="space-y-1.5">
          <Label>{t("resumes.design.font")}</Label>
          <Select value={meta.fontFamily} onValueChange={(value) => onChange("fontFamily", value)}>
            <SelectTrigger size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="inter">{t("resumes.design.sans")}</SelectItem>
              <SelectItem value="serif">{t("resumes.design.serif")}</SelectItem>
              <SelectItem value="mono">{t("resumes.design.mono")}</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>{t("resumes.design.photo")}</Label>
          <button
            type="button"
            role="switch"
            aria-checked={meta.showPhoto && takesPhoto}
            disabled={!takesPhoto || !hasPhoto}
            onClick={() => onChange("showPhoto", !meta.showPhoto)}
            className={cn(
              "flex w-full items-center justify-between gap-2 rounded-control border px-2.5 py-2 text-left text-[13px] transition-colors",
              meta.showPhoto && takesPhoto && hasPhoto
                ? "border-primary/50 bg-accent"
                : "hover:bg-accent/60",
              (!takesPhoto || !hasPhoto) && "cursor-not-allowed opacity-60 hover:bg-transparent",
            )}
          >
            <span className="flex items-center gap-2">
              <UserRoundIcon className="size-3.5 shrink-0" />
              {meta.showPhoto && takesPhoto && hasPhoto ? t("resumes.design.showing") : t("resumes.design.hidden")}
            </span>
            <span
              className={cn(
                "flex h-4 w-7 shrink-0 items-center rounded-full p-0.5 transition-colors",
                meta.showPhoto && takesPhoto && hasPhoto ? "bg-primary" : "bg-input",
              )}
            >
              <span
                className={cn(
                  "size-3 rounded-full bg-white transition-transform",
                  meta.showPhoto && takesPhoto && hasPhoto && "translate-x-3",
                )}
              />
            </span>
          </button>
          <p className="text-muted-foreground text-[11px] leading-relaxed">
            {!hasPhoto ? (
              <Rich
                text={t("resumes.design.addPhoto")}
                slots={{
                  settings: (
                    <Link href="/settings?tab=account" className="underline underline-offset-2">
                      {t("nav.settings")}
                    </Link>
                  ),
                }}
              />
            ) : !takesPhoto ? (
              t("resumes.design.noPhotoTemplate")
            ) : (
              t("resumes.design.photoHint")
            )}
          </p>
        </div>

        <div className="space-y-2">
          <Label>{t("resumes.new.accent")}</Label>
          <div className="flex gap-2">
            {ACCENTS.map((accent) => (
              <button
                key={accent}
                onClick={() => onChange("accent", accent)}
                aria-label={t("resumes.new.accentLabel", { color: accent })}
                className={cn(
                  "size-6 rounded-full transition-transform hover:scale-110",
                  meta.accent === accent &&
                    "ring-foreground/40 ring-2 ring-offset-2 ring-offset-popover",
                )}
                style={{ background: accent }}
              />
            ))}
          </div>
        </div>

        <Separator />

        <Slider
          label={t("resumes.design.textSize")}
          value={meta.fontSize}
          min={8}
          max={13}
          step={0.5}
          suffix="pt"
          onChange={(value) => onChange("fontSize", value)}
        />
        <Slider
          label={t("resumes.design.lineHeight")}
          value={meta.lineHeight}
          min={1.1}
          max={1.7}
          step={0.05}
          onChange={(value) => onChange("lineHeight", value)}
        />
        <Slider
          label={t("resumes.design.margins")}
          value={meta.pageMargin}
          min={24}
          max={80}
          step={2}
          suffix="px"
          onChange={(value) => onChange("pageMargin", value)}
        />
      </PopoverContent>
    </Popover>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  suffix = "",
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix?: string;
  onChange: (value: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <Label>{label}</Label>
        <span className="text-muted-foreground text-xs tabular-nums">
          {value}
          {suffix}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
        className="accent-[var(--primary)] w-full"
      />
    </div>
  );
}

function countLabel(section: ResumeSection) {
  switch (section.kind) {
    case "experience":
      return `${section.experience.length}`;
    case "education":
      return `${section.education.length}`;
    case "projects":
      return `${section.projects.length}`;
    case "skills":
      return `${section.skills.length}`;
    case "certifications":
      return `${section.certifications.length}`;
    case "custom":
      return `${section.items.length}`;
    default:
      return undefined;
  }
}
