import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeftIcon, SendIcon } from "lucide-react";
import { PageShell } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { FadeIn } from "@/components/motion";
import { requireUser } from "@/lib/auth";
import { getT } from "@/lib/i18n-server";
import { applicationDetail } from "@/server/application-detail";
import { ApplicationDetail } from "@/components/pipeline/application-detail";
import { NetworkPaths } from "@/components/network/network-paths";

export const dynamic = "force-dynamic";

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const [detail, t] = await Promise.all([applicationDetail(user.id, id), getT()]);
  if (!detail) notFound();

  return (
    <PageShell>
      <FadeIn>
        <div className="mb-4 flex items-center justify-between gap-2">
          <Button asChild variant="ghost" size="sm" className="text-muted-foreground -ml-2">
            <Link href="/applications">
              <ArrowLeftIcon /> {t("nav.board")}
            </Link>
          </Button>
          {/* The door into apply mode: posting, resume, answers and the
              checklist on one screen, ending in the move to Applied. */}
          <Button asChild variant={detail.application.stage === "WISHLIST" ? "default" : "outline"} size="sm">
            <Link href={`/applications/${id}/apply`}>
              <SendIcon /> {detail.application.stage === "WISHLIST" ? t("application.apply") : t("application.applyMode")}
            </Link>
          </Button>
        </div>

        <ApplicationDetail {...detail} />

        <NetworkPaths userId={user.id} applicationId={id} className="mt-8 max-w-2xl" />
      </FadeIn>
    </PageShell>
  );
}
