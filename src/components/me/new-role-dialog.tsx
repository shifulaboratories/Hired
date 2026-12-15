"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import { LoaderCircleIcon, PlusIcon } from "lucide-react";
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
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { createRoleAction } from "@/server/actions";
import { useT } from "@/components/locale";

export function NewRoleDialog() {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [form, setForm] = useState({
    company: "",
    title: "",
    location: "",
    startDate: "",
    endDate: "",
    isCurrent: false,
    background: "",
  });

  useEffect(() => {
    if (params.get("new") === "role") setOpen(true);
  }, [params]);

  const submit = () => {
    if (!form.company.trim() || !form.title.trim()) {
      toast.error(t("me.newRole.required"));
      return;
    }
    startTransition(async () => {
      const id = await createRoleAction(form);
      setOpen(false);
      setForm({
        company: "",
        title: "",
        location: "",
        startDate: "",
        endDate: "",
        isCurrent: false,
        background: "",
      });
      toast.success(t("me.newRole.added"));
      router.push(`/me/${id}`);
    });
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="default" data-new-button>
          <PlusIcon /> {t("me.newRole.trigger")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle>{t("me.newRole.title")}</DialogTitle>
          <DialogDescription>
            {t("me.newRole.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>{t("me.role.company")}</Label>
            <Input
              autoFocus
              value={form.company}
              onChange={(event) => setForm({ ...form, company: event.target.value })}
              placeholder="Stripe"
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("me.role.title")}</Label>
            <Input
              value={form.title}
              onChange={(event) => setForm({ ...form, title: event.target.value })}
              placeholder={t("me.newRole.titlePlaceholder")}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("me.role.location")}</Label>
            <Input
              value={form.location}
              onChange={(event) => setForm({ ...form, location: event.target.value })}
              placeholder={t("me.role.locationPlaceholder")}
            />
          </div>
          <div className="flex items-end gap-3 pb-2">
            <div className="flex items-center gap-2">
              <Switch
                id="current"
                checked={form.isCurrent}
                onCheckedChange={(checked) => setForm({ ...form, isCurrent: checked })}
              />
              <Label htmlFor="current">{t("me.role.current")}</Label>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label>{t("me.role.started")}</Label>
            <Input
              type="month"
              value={form.startDate}
              onChange={(event) => setForm({ ...form, startDate: event.target.value })}
            />
          </div>
          <div className="space-y-1.5">
            <Label>{t("me.role.ended")}</Label>
            <Input
              type="month"
              value={form.endDate}
              disabled={form.isCurrent}
              onChange={(event) => setForm({ ...form, endDate: event.target.value })}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label>{t("me.newRole.background")}</Label>
            <Textarea
              value={form.background}
              onChange={(event) => setForm({ ...form, background: event.target.value })}
              placeholder={t("me.newRole.backgroundPlaceholder")}
              className="min-h-28"
            />
          </div>
        </div>

        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            {t("common.cancel")}
          </Button>
          <Button variant="default" onClick={submit} disabled={pending}>
            {pending && <LoaderCircleIcon className="animate-spin" />}
            {t("me.newRole.create")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
