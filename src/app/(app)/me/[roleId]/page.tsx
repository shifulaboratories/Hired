import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeftIcon } from "lucide-react";
import { PageShell } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { FadeIn } from "@/components/motion";
import { getRole, highlightUsage } from "@/lib/data/me";
import { requireUser } from "@/lib/auth";
import { RoleEditor } from "@/components/me/role-editor";
import { getT } from "@/lib/i18n-server";

export const dynamic = "force-dynamic";

export default async function RolePage({ params }: { params: Promise<{ roleId: string }> }) {
  const [user, t] = await Promise.all([requireUser(), getT()]);
  const { roleId } = await params;
  const [role, usage] = await Promise.all([getRole(user.id, roleId), highlightUsage(user.id)]);
  if (!role) notFound();

  return (
    <PageShell>
      <FadeIn>
        <Button asChild variant="ghost" size="sm" className="text-muted-foreground -ml-2 mb-4">
          <Link href="/me">
            <ArrowLeftIcon /> {t("nav.me")}
          </Link>
        </Button>

        <RoleEditor
          role={{
            id: role.id,
            company: role.company,
            title: role.title,
            employmentType: role.employmentType,
            location: role.location,
            startDate: role.startDate,
            endDate: role.endDate,
            isCurrent: role.isCurrent,
            summary: role.summary,
            background: role.background,
            tags: role.tags,
            startUnconfirmed: role.startUnconfirmed,
            endUnconfirmed: role.endUnconfirmed,
            updatedAt: role.updatedAt.toISOString(),
          }}
          archived={role.highlights
            .filter((h) => h.archived)
            .map((h) => ({ id: h.id, text: h.text }))}
          highlights={role.highlights.filter((h) => !h.archived).map((h) => ({
            id: h.id,
            text: h.text,
            impact: h.impact,
            strength: h.strength,
            tags: h.tags,
            usedIn: (usage.get(h.id) ?? []).map((use) => ({ resumeId: use.resumeId, name: use.name })),
          }))}
          notes={role.notes.map((note) => ({
            id: note.id,
            title: note.title,
            body: note.body,
            kind: note.kind,
          }))}
        />
      </FadeIn>
    </PageShell>
  );
}
