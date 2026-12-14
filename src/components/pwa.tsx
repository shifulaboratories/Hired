"use client";

import { useEffect, useState } from "react";
import { WifiOffIcon } from "lucide-react";

/**
 * Registers the service worker (public/sw.js) and says so when the browser is
 * offline, because a page served from the offline copy looks exactly like a
 * live one and the difference matters: nothing you change will save.
 *
 * Production only. In development the worker would cache pages that are being
 * rebuilt under it, which is a way to spend an afternoon debugging the wrong
 * version of a screen.
 */
export function Pwa() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  if (!offline) return null;
  return (
    <div
      role="status"
      className="bg-foreground text-background fixed inset-x-0 bottom-0 z-50 flex items-center justify-center gap-2 px-4 py-2 text-[13px] sm:bottom-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2 sm:rounded-full"
    >
      <WifiOffIcon className="size-3.5" />
      You're offline. This is the last copy you opened, and changes won't save until you're back.
    </div>
  );
}

/** The worker registration, waiting for it if the page loaded before it did. */
export async function serviceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!("serviceWorker" in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration("/");
  if (existing) return existing;
  // Development has no automatic registration; turning on notifications is
  // the one thing that registers it there too, because push needs a worker.
  return navigator.serviceWorker.register("/sw.js");
}
