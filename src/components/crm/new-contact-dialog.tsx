"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ClipboardPasteIcon, LoaderCircleIcon, PlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { parseContactPaste, type ParsedContact } from "@/lib/contact-parse";
import { createContactFromPasteAction } from "@/server/actions-qol";

const FIELDS: { key: keyof ParsedContact; label: string; placeholder: string }[] = [
  { key: "name", label: "Name", placeholder: "Sam Ortiz" },
  { key: "title", label: "Title", placeholder: "Technical Recruiter" },
  { key: "company", label: "Company", placeholder: "Northbeam Freight" },
  { key: "email", label: "Email", placeholder: "sam@northbeam.com" },
  { key: "phone", label: "Phone", placeholder: "+1 415 555 0134" },
  { key: "linkedin", label: "LinkedIn", placeholder: "linkedin.com/in/…" },
];

const BLANK: ParsedContact = { name: "", title: "", company: "", email: "", phone: "", linkedin: "", website: "" };

/**
 * Add a person by pasting what you already have: their LinkedIn link, or the
 * signature off the bottom of their email. The paste fills the fields and the
 * fields stay editable, because a name read out of a link is a guess. Saved
 * through the same createContact that create_contact uses.
 */
export function NewContactDialog() {
  const [open, setOpen] = useState(false);
  const [paste, setPaste] = useState("");
  const [values, setValues] = useState<ParsedContact>(BLANK);
  const [pending, start] = useTransition();
  const router = useRouter();

  const read = (text: string) => {
    setPaste(text);
    const parsed = parseContactPaste(text);
    // Fill only what the paste found, and never over something typed.
    setValues((current) => {
      const next = { ...current };
      for (const key of Object.keys(parsed) as (keyof ParsedContact)[]) {
        if (parsed[key] && !current[key]) next[key] = parsed[key];
      }
      return next;
    });
  };

  const submit = () => {
    if (!values.name.trim()) {
      toast.error("Give them a name first.");
      return;
    }
    start(async () => {
      try {
        const id = await createContactFromPasteAction(values);
        setOpen(false);
        setPaste("");
        setValues(BLANK);
        router.push(`/crm/contacts/${id}`);
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not add that person.");
      }
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setPaste("");
          setValues(BLANK);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm" className="shrink-0" data-new-button>
          <PlusIcon /> Add a person
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add a person</DialogTitle>
          <DialogDescription>
            Paste their LinkedIn link or the signature from their email, and the fields fill in. Check them
            before you save.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="contact-paste" className="flex items-center gap-1.5">
              <ClipboardPasteIcon className="size-3.5" /> Paste
            </Label>
            <Textarea
              id="contact-paste"
              rows={4}
              autoFocus
              value={paste}
              onChange={(event) => read(event.target.value)}
              placeholder={"linkedin.com/in/sam-ortiz\n\nor\n\nSam Ortiz\nTechnical Recruiter | Northbeam Freight\nsam@northbeam.com"}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {FIELDS.map((field) => (
              <div key={field.key} className="space-y-1.5">
                <Label htmlFor={`contact-${field.key}`}>{field.label}</Label>
                <Input
                  id={`contact-${field.key}`}
                  value={values[field.key]}
                  onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
                  onKeyDown={(event) => event.key === "Enter" && submit()}
                  placeholder={field.placeholder}
                />
              </div>
            ))}
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={pending || !values.name.trim()}>
            {pending && <LoaderCircleIcon className="animate-spin" />}
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
