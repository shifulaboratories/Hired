"use client";

import { useRef, useTransition } from "react";
import { useRouter } from "next/navigation";
import { UploadIcon, UserPlusIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { contactFromConnectionAction, importConnectionsAction } from "@/server/actions-career";

/** A LinkedIn connection made into a contact, so an ask has somewhere to live. */
export function AddConnectionButton({ connectionId, companyId }: { connectionId: string; companyId: string }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      size="xs"
      variant="ghost"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const result = await contactFromConnectionAction(connectionId, companyId);
          if (!result.ok) {
            toast.error(result.reason);
            return;
          }
          toast.success(result.created ? "Added under People." : "Already under People.");
          router.refresh();
        })
      }
      aria-label="Add as a contact"
    >
      <UserPlusIcon />
      Add
    </Button>
  );
}

/**
 * Connections.csv, or the whole LinkedIn zip, read in the browser. The file
 * never leaves the page whole: the same pure translation the import tool uses
 * turns it into rows, and only the rows are sent.
 */
export function ImportConnections({ label = "Load LinkedIn connections" }: { label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const router = useRouter();

  const read = (file: File) =>
    start(async () => {
      try {
        const { unzipEntries, translateLinkedInArchive } = await import("@/lib/linkedin-archive");
        const entries = /\.zip$/i.test(file.name)
          ? await unzipEntries(new Uint8Array(await file.arrayBuffer()))
          : [{ name: "Connections.csv", text: await file.text() }];
        const { connections } = translateLinkedInArchive(entries, { connections: true });
        if (connections.length === 0) {
          toast.error("No connections in that file. LinkedIn calls it Connections.csv.");
          return;
        }
        const result = await importConnectionsAction(connections);
        if (!result.ok) {
          toast.error(result.reason);
          return;
        }
        toast.success(
          `${result.stored} connections loaded${result.capped ? ", the first 5,000 of them" : ""}. They are not added to People.`,
        );
        router.refresh();
      } catch {
        toast.error("Could not read that file.");
      }
    });

  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".csv,.zip,text/csv,application/zip"
        className="hidden"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) read(file);
          event.target.value = "";
        }}
      />
      <Button size="xs" variant="outline" disabled={pending} onClick={() => input.current?.click()}>
        <UploadIcon />
        {pending ? "Reading…" : label}
      </Button>
    </>
  );
}
