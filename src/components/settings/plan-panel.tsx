"use client";

import { useState, useTransition } from "react";
import { ArrowUpRightIcon, CheckIcon, CopyIcon, MinusIcon, SendIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { inviteFriendAction } from "@/server/actions";

type Usage = { used: number; cap: number | null };

export type PlanPanelProps = {
  plan: {
    tier: "unlimited" | "paid" | "free";
    limitsOn: boolean;
    price: string;
    usage: { applications: Usage; resumes: Usage };
    features: { key: string; label: string; included: boolean }[];
    upgradeUrl: string;
    portalUrl: string;
  };
  friends: {
    allowed: number;
    left: number;
    sent: { email: string; status: "joined" | "waiting" | "expired"; sentAt: string }[];
  };
};

const TIER_TITLE = { unlimited: "Everything included", paid: "Paid plan", free: "Free plan" } as const;

/**
 * The Plan tab: what this account can do, what it is using, the way to pay or
 * manage paying, and the friends it can bring in. Everything here is also
 * reachable by tool — whoami carries the plan and invite_friend sends one.
 */
export function PlanPanel({ plan, friends }: PlanPanelProps) {
  return (
    <div className="space-y-4">
      {plan.limitsOn ? <PlanCard plan={plan} /> : null}
      {friends.allowed > 0 ? <FriendsCard initial={friends} /> : null}
    </div>
  );
}

function PlanCard({ plan }: { plan: PlanPanelProps["plan"] }) {
  const meters = [
    { label: "Applications on the board", ...plan.usage.applications },
    { label: "Resumes", ...plan.usage.resumes },
  ];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-baseline justify-between gap-3">
          <span>{TIER_TITLE[plan.tier]}</span>
          {plan.tier === "free" && plan.price ? (
            <span className="text-muted-foreground text-[13px] font-normal">
              Paid plan: {plan.price}
            </span>
          ) : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {meters.map((meter) => (
            <div key={meter.label} className="rounded-lg border px-3 py-2.5">
              <div className="text-muted-foreground text-xs">{meter.label}</div>
              <div className="text-sm tabular-nums">
                {meter.used}
                {meter.cap !== null ? ` of ${meter.cap}` : ""}
                {meter.cap === null ? <span className="text-muted-foreground"> · no cap</span> : null}
              </div>
              {meter.cap !== null ? (
                <div className="bg-muted mt-2 h-1.5 overflow-hidden rounded-full">
                  <div
                    className="bg-primary h-full"
                    style={{ width: `${Math.min(100, (meter.used / meter.cap) * 100)}%` }}
                  />
                </div>
              ) : null}
            </div>
          ))}
        </div>

        <p className="text-muted-foreground text-xs font-medium">
          {plan.tier === "free" ? "The paid plan adds" : "Included"}
        </p>
        <ul className="-mt-3 space-y-1.5 text-[13px]">
          {plan.features.map((feature) => (
            <li key={feature.key} className="flex items-start gap-2">
              {feature.included ? (
                <CheckIcon className="text-primary mt-0.5 size-3.5 shrink-0" />
              ) : (
                <MinusIcon className="text-muted-foreground mt-0.5 size-3.5 shrink-0" />
              )}
              <span className={feature.included ? "" : "text-muted-foreground"}>{feature.label}</span>
            </li>
          ))}
        </ul>

        <div className="flex flex-wrap gap-2">
          {plan.upgradeUrl ? (
            <Button asChild size="sm">
              <a href={plan.upgradeUrl} rel="noopener">
                Upgrade <ArrowUpRightIcon className="size-3.5" />
              </a>
            </Button>
          ) : null}
          {plan.portalUrl ? (
            <Button asChild size="sm" variant="outline">
              <a href={plan.portalUrl} target="_blank" rel="noopener noreferrer">
                Manage billing <ArrowUpRightIcon className="size-3.5" />
              </a>
            </Button>
          ) : null}
        </div>
        {plan.tier === "free" && !plan.upgradeUrl ? (
          <p className="text-muted-foreground text-xs">
            Paying isn&apos;t set up on this instance yet. Ask whoever runs it.
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}

function FriendsCard({ initial }: { initial: PlanPanelProps["friends"] }) {
  const [email, setEmail] = useState("");
  const [left, setLeft] = useState(initial.left);
  const [sent, setSent] = useState(initial.sent);
  const [link, setLink] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const send = () =>
    startTransition(async () => {
      try {
        const result = await inviteFriendAction(email);
        setLeft(result.left);
        setSent([{ email: result.email, status: "waiting", sentAt: new Date().toISOString() }, ...sent]);
        setEmail("");
        if (result.emailSent) {
          setLink(null);
          toast.success(`Invitation sent to ${result.email}`);
        } else {
          setLink(result.acceptUrl);
          toast.message("The invitation is ready, but the email didn't go out. Send them the link yourself.");
        }
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Couldn't send that invitation.");
      }
    });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Invite a friend</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-muted-foreground text-[13px]">
          Someone else looking for work? Invite them straight in, past the waitlist. You have{" "}
          <span className="text-foreground tabular-nums">{left}</span> of {initial.allowed} left. One
          that expires unused comes back to you.
        </p>
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (email.trim()) send();
          }}
        >
          <Input
            type="email"
            placeholder="friend@example.com"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={pending || left === 0}
            aria-label="Your friend's email"
          />
          <Button type="submit" size="sm" disabled={pending || left === 0 || !email.trim()}>
            <SendIcon className="size-3.5" /> Invite
          </Button>
        </form>
        {link ? (
          <div className="flex items-center gap-2">
            <code className="bg-muted/70 min-w-0 flex-1 truncate rounded-lg border px-2.5 py-2 font-mono text-[12px]">
              {link}
            </code>
            <Button
              size="sm"
              variant="secondary"
              onClick={async () => {
                await navigator.clipboard.writeText(link);
                toast.success("Link copied");
              }}
            >
              <CopyIcon className="size-3.5" /> Copy
            </Button>
          </div>
        ) : null}
        {sent.length > 0 ? (
          <ul className="divide-y rounded-lg border text-[13px]">
            {sent.map((row) => (
              <li key={`${row.email}-${row.sentAt}`} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="min-w-0 truncate">{row.email}</span>
                <span className="text-muted-foreground shrink-0 text-xs">
                  {row.status === "joined" ? "Joined" : row.status === "waiting" ? "Waiting" : "Expired"}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </CardContent>
    </Card>
  );
}
