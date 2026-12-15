"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellIcon, LoaderCircleIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { serviceWorker } from "@/components/pwa";
import {
  pushPublicKeyAction,
  setPushPreferencesAction,
  subscribePushAction,
  testPushAction,
  unsubscribePushAction,
} from "@/server/actions-platform";

export type NotificationsProps = {
  preferences: { dailySummary: boolean; summaryHour: number; interviewReminders: boolean; jobMatches: boolean };
  devices: { id: string; label: string; createdAt: string }[];
};

function keyBytes(base64url: string): Uint8Array {
  const padded = base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob(padded);
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

/**
 * Notifications on this device: turn them on here, in the browser that should
 * get them, because only that browser can make a subscription. What gets sent
 * and the list of devices are also reachable by set_push_notifications.
 */
export function NotificationsPanel({ initial }: { initial: NotificationsProps }) {
  const [prefs, setPrefs] = useState(initial.preferences);
  const devices = initial.devices;
  const router = useRouter();
  const [here, setHere] = useState<"unknown" | "unsupported" | "denied" | "on" | "off">("unknown");
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setHere("unsupported");
      return;
    }
    if (Notification.permission === "denied") {
      setHere("denied");
      return;
    }
    navigator.serviceWorker
      .getRegistration("/")
      .then((registration) => registration?.pushManager.getSubscription())
      .then((subscription) => {
        setHere(subscription ? "on" : "off");
      })
      .catch(() => setHere("off"));
  }, []);

  const turnOn = () =>
    start(async () => {
      try {
        const permission = await Notification.requestPermission();
        if (permission !== "granted") {
          setHere(permission === "denied" ? "denied" : "off");
          return;
        }
        const registration = await serviceWorker();
        if (!registration) throw new Error("This browser has no service worker support.");
        await navigator.serviceWorker.ready;
        const key = await pushPublicKeyAction();
        const subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes(key) as BufferSource,
        });
        const json = subscription.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
        const result = await subscribePushAction(json);
        if (!result.ok) throw new Error(result.error);
        setHere("on");
        router.refresh();
        toast.success("Notifications are on for this device");
      } catch (error) {
        toast.error(error instanceof Error ? error.message : "Could not turn notifications on.");
      }
    });

  const turnOff = () =>
    start(async () => {
      const registration = await navigator.serviceWorker.getRegistration("/");
      const subscription = await registration?.pushManager.getSubscription();
      if (subscription) {
        await unsubscribePushAction(subscription.endpoint);
        await subscription.unsubscribe().catch(() => false);
      }
      setHere("off");
      router.refresh();
    });

  const save = (patch: Partial<typeof prefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    start(async () => {
      const result = await setPushPreferencesAction(patch);
      if (!result.ok) {
        setPrefs(prefs);
        toast.error(result.error);
      }
    });
  };

  return (
    <section className="space-y-3 rounded-xl border px-4 py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BellIcon className="text-muted-foreground size-4" />
          <p className="text-[13.5px] font-medium">Notifications</p>
        </div>
        {here === "on" ? (
          <div className="flex items-center gap-1.5">
            <Button
              variant="ghost"
              size="xs"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await testPushAction();
                  if (result.ok) toast.success(`Sent to ${result.value.sent} device${result.value.sent === 1 ? "" : "s"}`);
                  else toast.error(result.error);
                })
              }
            >
              Send a test
            </Button>
            <Button variant="ghost" size="xs" className="text-muted-foreground" disabled={pending} onClick={turnOff}>
              Turn off here
            </Button>
          </div>
        ) : here === "off" ? (
          <Button variant="outline" size="sm" disabled={pending} onClick={turnOn}>
            {pending && <LoaderCircleIcon className="animate-spin" />}
            Turn on for this device
          </Button>
        ) : null}
      </div>
      <p className="text-muted-foreground text-[13px]">
        A morning summary of what's due, only on a day something is, and a reminder about an hour
        before each interview. On a phone, add Hired to your home screen first; iPhones only allow
        notifications from an installed app.
      </p>
      {here === "unsupported" && (
        <p className="text-faint text-[12px]">This browser can't receive notifications.</p>
      )}
      {here === "denied" && (
        <p className="text-faint text-[12px]">
          Notifications are blocked for this site in the browser's settings. Allow them there, then
          come back.
        </p>
      )}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-[13px]">
          Morning summary
          <Switch checked={prefs.dailySummary} onCheckedChange={(value) => save({ dailySummary: value })} />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-[13px]">
          Interview reminders
          <Switch
            checked={prefs.interviewReminders}
            onCheckedChange={(value) => save({ interviewReminders: value })}
          />
        </label>
        <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2 text-[13px]">
          Strong job matches
          <Switch checked={prefs.jobMatches} onCheckedChange={(value) => save({ jobMatches: value })} />
        </label>
      </div>
      <div className="flex items-center gap-2 text-[13px]">
        <span className="text-muted-foreground">Summary at</span>
        <Select value={String(prefs.summaryHour)} onValueChange={(value) => save({ summaryHour: Number(value) })}>
          <SelectTrigger size="sm" className="w-24">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Array.from({ length: 24 }, (_, hour) => (
              <SelectItem key={hour} value={String(hour)}>
                {String(hour).padStart(2, "0")}:00
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {devices.length > 0 && (
        <ul className="text-faint space-y-0.5 text-[12px]">
          {devices.map((device) => (
            <li key={device.id}>
              {device.label || "A browser"}, since {new Date(device.createdAt).toLocaleDateString()}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
