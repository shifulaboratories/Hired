"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircleIcon, PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { capturePastedLinkAction } from "@/server/actions-qol";
import { useT } from "@/components/locale";

/** One tap from a shared link to a tracked job, through capture_job_posting's data function. */
export function ShareCapture({ url }: { url: string }) {
  const router = useRouter();
  const t = useT();
  const [pending, start] = useTransition();
  const [result, setResult] = useState<Awaited<ReturnType<typeof capturePastedLinkAction>> | null>(null);

  const capture = () =>
    start(async () => {
      const outcome = await capturePastedLinkAction(url);
      if (outcome.ok) router.push(`/applications/${outcome.id}`);
      else setResult(outcome);
    });

  return (
    <div className="bg-card shadow-card space-y-3 rounded-xl p-4">
      <p className="text-faint truncate text-[12.5px]">{url}</p>
      {result && !result.ok ? (
        <div className="space-y-2">
          <p className="text-[13px]">{result.reason}</p>
          <div className="flex flex-wrap gap-2">
            {result.duplicateId ? (
              <Button asChild size="sm">
                <Link href={`/applications/${result.duplicateId}`}>{t("today.share.openExisting")}</Link>
              </Button>
            ) : (
              <Button asChild size="sm">
                <Link href="/applications?new=1">{t("today.share.addByHand")}</Link>
              </Button>
            )}
          </div>
        </div>
      ) : (
        <Button onClick={capture} disabled={pending}>
          {pending ? <LoaderCircleIcon className="animate-spin" /> : <PlusIcon />}
          {t("today.share.addToWishlist")}
        </Button>
      )}
    </div>
  );
}
