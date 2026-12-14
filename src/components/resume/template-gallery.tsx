"use client";

import { useState } from "react";
import { CheckIcon, LayoutGridIcon, ShieldCheckIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PaperThumb } from "@/components/resume/paper-thumb";
import { ResumePaper, type PaperSettings } from "@/components/resume/resume-paper";
import { RESUME_TEMPLATES } from "@/lib/resume-templates";
import type { ResumeDoc } from "@/lib/resume-schema";
import { cn } from "@/lib/utils";

/**
 * Every template, showing THIS resume, side by side.
 *
 * The select in the Design popover names templates; it cannot show one. A
 * template is a look, and the only honest preview of a look is your own words
 * in it, so each card renders the document being edited at thumbnail scale with
 * the same paper the editor and the PDF use. Picking one is the same write as
 * the select: one click, one undo step.
 */
export function TemplateGallery({
  doc,
  settings,
  onPick,
}: {
  doc: ResumeDoc;
  settings: PaperSettings;
  onPick: (template: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="w-full"
        onClick={() => setOpen(true)}
      >
        <LayoutGridIcon /> Compare templates
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>Templates</DialogTitle>
            <DialogDescription>
              Your resume in each one. Picking a template changes only the look, never the words.
            </DialogDescription>
          </DialogHeader>
          {/* Rendered only while open: eight full documents is real work, and
              nobody pays for it until they ask to compare. */}
          {open && (
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {RESUME_TEMPLATES.map((template) => {
                const current = template.key === settings.template;
                return (
                  <button
                    key={template.key}
                    type="button"
                    onClick={() => {
                      onPick(template.key);
                      setOpen(false);
                    }}
                    aria-pressed={current}
                    className={cn(
                      "group rounded-card overflow-hidden border text-left transition-shadow hover:shadow-md",
                      current && "ring-primary ring-2",
                    )}
                  >
                    <PaperThumb className="aspect-[8.5/11] border-b">
                      <ResumePaper doc={doc} settings={{ ...settings, template: template.key }} />
                    </PaperThumb>
                    <div className="space-y-0.5 px-2.5 py-2">
                      <div className="flex items-center gap-1.5 text-[13px] font-medium">
                        {template.name}
                        {current && <CheckIcon className="text-primary size-3.5" />}
                      </div>
                      <div className="text-muted-foreground text-[11.5px] leading-snug">
                        {template.hint}
                      </div>
                      {template.atsSafe && (
                        <div className="text-muted-foreground flex items-center gap-1 text-[11px]">
                          <ShieldCheckIcon className="size-3" /> One column, reads in order
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
