"use client";

import Link from "next/link";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UserPlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { scheduleContactPingAction } from "@/server/actions";
import { useViewerZone } from "@/components/viewer-zone";
import { civilDay } from "@/lib/time";
import { DateField } from "@/components/ui/date-field";
import { useT } from "@/components/locale";

export type PingCandidate = { id: string; name: string; detail: string };

/**
 * Put someone on the chase list.
 *
 * This used to be a date box on the contact record, which is the wrong place
 * twice over: you were reading about a person, not planning your week, and
 * scheduling anything meant remembering who to open first. Here the question
 * is the other way round — who am I chasing, and when — which is the question
 * this page exists to answer.
 */
export function PingScheduler({ contacts }: { contacts: PingCandidate[] }) {
  const router = useRouter();
  const t = useT();
  const [open, setOpen] = useState(false);
  const [person, setPerson] = useState<PingCandidate | null>(null);
  const zone = useViewerZone();
  // A week out on the reader's calendar. `toISOString` would have offered them
  // UTC's day, which is the wrong one on one side of Greenwich or the other.
  const [date, setDate] = useState(() =>
    civilDay(new Date(Date.now() + 7 * 86_400_000), zone),
  );
  const [pending, startTransition] = useTransition();

  const schedule = () => {
    if (!person) return;
    startTransition(async () => {
      try {
        await scheduleContactPingAction(person.id, date);
        toast.success(t("today.ping.onList", { name: person.name }));
        setPerson(null);
        router.refresh();
      } catch (error) {
        toast.error(error instanceof Error ? error.message : t("today.ping.couldNot"));
      }
    });
  };

  if (contacts.length === 0) {
    return (
      <div className="space-y-3">
        <p className="text-faint text-[12.5px] leading-snug">
          {t("today.ping.empty")}
        </p>
        <Button asChild variant="outline" size="sm">
          <Link href="/crm/contacts">{t("today.ping.addSomeone")}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="flex gap-1.5">
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button
              variant="outline"
              size="sm"
              className="min-w-0 flex-1 justify-start font-normal"
              aria-label={t("today.ping.who")}
            >
              <UserPlusIcon />
              <span className="truncate">{person ? person.name : t("today.ping.pick")}</span>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-0" align="start">
            <Command>
              <CommandInput placeholder={t("today.ping.search")} />
              <CommandList>
                <CommandEmpty>{t("today.ping.noMatch")}</CommandEmpty>
                {contacts.map((contact) => (
                  <CommandItem
                    key={contact.id}
                    value={`${contact.name} ${contact.detail}`}
                    onSelect={() => {
                      setPerson(contact);
                      setOpen(false);
                    }}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-[13px]">{contact.name}</div>
                      {contact.detail && (
                        <div className="text-faint truncate text-[11.5px]">{contact.detail}</div>
                      )}
                    </div>
                  </CommandItem>
                ))}
              </CommandList>
            </Command>
          </PopoverContent>
        </Popover>
        <DateField
          value={date}
          onChange={setDate}
          ariaLabel={t("today.ping.when")}
          placeholder={t("today.ping.pickDay")}
          className="w-44"
          clearable={false}
        />
      </div>
      <Button
        size="sm"
        variant="outline"
        className="w-full"
        disabled={pending || !person}
        onClick={schedule}
      >
        {t("today.ping.schedule")}
      </Button>
    </div>
  );
}
