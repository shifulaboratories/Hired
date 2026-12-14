import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeftIcon, SendIcon } from "lucide-react";
import { PageShell } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { FadeIn } from "@/components/motion";
import { requireUser } from "@/lib/auth";
import { applicationDetail } from "@/server/application-detail";
import { ApplicationDetail } from "@/components/pipeline/application-detail";
import { NetworkPaths } from "@/components/network/network-paths";

export const dynamic = "force-dynamic";

export default async function ApplicationPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const detail = await applicationDetail(user.id, id);
  if (!detail) notFound();

  return (
    <PageShell>
      <FadeIn>
        <div className="mb-4 flex items-center justify-between gap-2">
          <Button asChild variant="ghost" size="sm" className="text-muted-foreground -ml-2">
            <Link href="/applications">
              <ArrowLeftIcon /> Board
            </Link>
          </Button>
          {/* The door into apply mode: posting, resume, answers and the
              checklist on one screen, ending in the move to Applied. */}
          <Button asChild variant={detail.application.stage === "WISHLIST" ? "default" : "outline"} size="sm">
            <Link href={`/applications/${id}/apply`}>
              <SendIcon /> {detail.application.stage === "WISHLIST" ? "Apply" : "Apply mode"}
            </Link>
          </Button>
        </div>

        <ApplicationDetail {...detail} />

        <NetworkPaths userId={user.id} applicationId={id} className="mt-8 max-w-2xl" />
      </FadeIn>
    </PageShell>
  );
}
