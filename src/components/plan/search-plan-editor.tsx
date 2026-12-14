"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { PencilIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { saveSearchPlan } from "@/server/actions";

export type PlanInitial = {
  titles: string[];
  locations: string[];
  companies: string[];
  salaryFloor: number | null;
  salaryCurrency: string;
  weeklyApplications: number;
  weeklyOutreach: number;
};

export const EMPTY_PLAN: PlanInitial = {
  titles: [],
  locations: [],
  companies: [],
  salaryFloor: null,
  salaryCurrency: "",
  weeklyApplications: 0,
  weeklyOutreach: 0,
};

const list = (value: string) =>
  value
    .split(/[,\n]/)
    .map((part) => part.trim())
    .filter(Boolean);

/**
 * The plan's dialog on Today. The form itself is SearchPlanForm, which the
 * first-hour wizard shows inline, so there is one form for the plan.
 */
export function SearchPlanEditor({
  initial,
  exists,
}: {
  initial: PlanInitial;
  exists: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant={exists ? "ghost" : "default"}
          size="xs"
          className={exists ? "text-muted-foreground" : ""}
        >
          <PencilIcon /> {exists ? "Edit" : "Set your plan"}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Your search plan</DialogTitle>
          <DialogDescription>
            A role on a board you watch reaches your feed when every word of one
            title is in its title. Separate entries with commas.
          </DialogDescription>
        </DialogHeader>
        <SearchPlanForm initial={initial} onSaved={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

/**
 * Lists are typed comma-separated, because a plan is three titles and two
 * places, not a thing that needs a chip editor.
 */
export function SearchPlanForm({
  initial,
  onSaved,
  submitLabel = "Save plan",
}: {
  initial: PlanInitial;
  onSaved?: () => void;
  submitLabel?: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [titles, setTitles] = useState(initial.titles.join(", "));
  const [locations, setLocations] = useState(initial.locations.join(", "));
  const [companies, setCompanies] = useState(initial.companies.join(", "));
  const [floor, setFloor] = useState(
    initial.salaryFloor ? String(initial.salaryFloor) : "",
  );
  const [currency, setCurrency] = useState(initial.salaryCurrency || "USD");
  const [weekly, setWeekly] = useState(
    initial.weeklyApplications ? String(initial.weeklyApplications) : "",
  );
  const [outreach, setOutreach] = useState(
    initial.weeklyOutreach ? String(initial.weeklyOutreach) : "",
  );

  const save = () =>
    start(async () => {
      try {
        const amount = floor.replace(/[^\d]/g, "");
        await saveSearchPlan({
          titles: list(titles),
          locations: list(locations),
          companies: list(companies),
          salaryFloor: amount ? Number(amount) : null,
          salaryCurrency: amount ? currency.trim().toUpperCase() : "",
          weeklyApplications: weekly ? Number(weekly) : 0,
          weeklyOutreach: outreach ? Number(outreach) : 0,
        });
        toast.success("Plan saved. The feed has been re-scored against it.");
        onSaved?.();
        router.refresh();
      } catch (error) {
        toast.error(
          error instanceof Error ? error.message : "Could not save the plan.",
        );
      }
    });

  return (
    <div className="grid gap-3">
      <Field label="Titles" hint="product manager, product lead">
        <Input
          value={titles}
          onChange={(event) => setTitles(event.target.value)}
        />
      </Field>
      <Field label="Where" hint="remote, new york. Empty means anywhere">
        <Input
          value={locations}
          onChange={(event) => setLocations(event.target.value)}
        />
      </Field>
      <Field
        label="Target companies"
        hint="Weights the feed. Watch their boards from the company page"
      >
        <Input
          value={companies}
          onChange={(event) => setCompanies(event.target.value)}
        />
      </Field>
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <Field
          label="The least you would take, a year"
          hint="Roles below it are marked, not hidden"
        >
          <Input
            inputMode="numeric"
            value={floor}
            onChange={(event) => setFloor(event.target.value)}
          />
        </Field>
        <Field label="Currency">
          <Input
            value={currency}
            maxLength={3}
            onChange={(event) => setCurrency(event.target.value)}
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Applications a week">
          <Input
            inputMode="numeric"
            value={weekly}
            onChange={(event) =>
              setWeekly(event.target.value.replace(/\D/g, ""))
            }
          />
        </Field>
        <Field label="People contacted a week">
          <Input
            inputMode="numeric"
            value={outreach}
            onChange={(event) =>
              setOutreach(event.target.value.replace(/\D/g, ""))
            }
          />
        </Field>
      </div>
      <div className="flex justify-end">
        <Button onClick={save} disabled={pending}>
          {pending ? "Saving…" : submitLabel}
        </Button>
      </div>
    </div>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="grid gap-1">
      <Label className="text-[12px]">{label}</Label>
      {children}
      {hint && <p className="text-faint text-[11px]">{hint}</p>}
    </div>
  );
}
