"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { HardDriveUploadIcon, LoaderCircleIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  disconnectBackupAction,
  runBackupAction,
  setBackupScheduleAction,
} from "@/server/actions-platform";

type Provider = "GOOGLE_DRIVE" | "DROPBOX";
type Cadence = "DAILY" | "WEEKLY" | "OFF";

export type BackupDestinationProps = {
  provider: Provider;
  label: string;
  connected: boolean;
  available: boolean;
  accountEmail: string;
  cadence: Cadence;
  keep: number;
  lastBackupAt: string | null;
  lastBackupName: string;
  lastError: string;
  connectPath: string;
};

const NOTICE: Record<string, string> = {
  connected: "Connected. The first backup goes out on the next scheduled run, or press Back up now.",
  not_set_up: "That is not set up here yet. Whoever runs this can add it under Admin → Configuration.",
  cancelled: "Nothing was connected.",
  no_refresh_token: "The provider didn't hand back a lasting grant. Try connecting again.",
  no_scopes: "Drive access wasn't granted, so there is nowhere to write. Try again and leave the box ticked.",
  expired_state: "That took too long. Start again.",
  failed: "Connecting failed. The event log has the details for whoever runs this instance.",
};

/**
 * Backups to the person's own Drive or Dropbox. The same reads and writes as
 * set_backup; connecting is the one step that needs this screen, because a
 * consent page needs a browser.
 */
export function BackupsPanel({ destinations, notice }: { destinations: BackupDestinationProps[]; notice?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const offered = destinations.filter((destination) => destination.available || destination.connected);

  const act = (run: () => Promise<{ ok: boolean; error?: string }>, success?: string) =>
    start(async () => {
      const result = await run();
      if (!result.ok) toast.error(result.error ?? "That did not work.");
      else if (success) toast.success(success);
      router.refresh();
    });

  return (
    <section className="space-y-3 rounded-xl border px-4 py-3.5">
      <div className="flex items-center gap-2">
        <HardDriveUploadIcon className="text-muted-foreground size-4" />
        <p className="text-[13.5px] font-medium">Backups</p>
      </div>
      <p className="text-muted-foreground text-[13px]">
        Your whole workspace, copied to your own storage on a schedule as one file you can restore
        anywhere with import. Drive sees only the files this app makes; Dropbox keeps them in an
        app folder.
      </p>
      {notice && NOTICE[notice] && <p className="text-[12.5px]">{NOTICE[notice]}</p>}
      {offered.length === 0 && (
        <p className="text-faint text-[12px]">
          Neither Google Drive nor Dropbox is set up on this instance. Whoever runs it adds one
          under Admin → Configuration. Until then, download everything from the Account tab by hand.
        </p>
      )}
      {offered.map((destination) => (
        <div key={destination.provider} className="space-y-1.5 rounded-lg border px-3 py-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[13px] font-medium">
              {destination.label}
              {destination.accountEmail && (
                <span className="text-muted-foreground font-normal"> · {destination.accountEmail}</span>
              )}
            </p>
            {destination.connected ? (
              <div className="flex items-center gap-1.5">
                <Select
                  value={destination.cadence}
                  onValueChange={(value) =>
                    act(() => setBackupScheduleAction(destination.provider, { cadence: value as Cadence }))
                  }
                >
                  <SelectTrigger size="sm" className="w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="DAILY">Daily</SelectItem>
                    <SelectItem value="WEEKLY">Weekly</SelectItem>
                    <SelectItem value="OFF">Paused</SelectItem>
                  </SelectContent>
                </Select>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pending}
                  onClick={() => act(() => runBackupAction(destination.provider), "Backed up")}
                >
                  {pending && <LoaderCircleIcon className="animate-spin" />}
                  Back up now
                </Button>
                <Button
                  variant="ghost"
                  size="xs"
                  className="text-muted-foreground hover:text-destructive"
                  disabled={pending}
                  onClick={() => act(() => disconnectBackupAction(destination.provider), "Disconnected")}
                >
                  Disconnect
                </Button>
              </div>
            ) : (
              <Button variant="outline" size="sm" asChild>
                <a href={destination.connectPath}>Connect</a>
              </Button>
            )}
          </div>
          {destination.connected && (
            <p className="text-faint text-[12px]">
              {destination.lastError
                ? `The last attempt failed: ${destination.lastError}`
                : destination.lastBackupAt
                  ? `Last backup ${new Date(destination.lastBackupAt).toLocaleString()}, ${destination.lastBackupName}. Keeping the newest ${destination.keep}.`
                  : `No backup yet. Keeping the newest ${destination.keep} once they start.`}
            </p>
          )}
        </div>
      ))}
    </section>
  );
}
