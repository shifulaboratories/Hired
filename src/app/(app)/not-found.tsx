import Link from "next/link";
import { SearchXIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, PageShell } from "@/components/page-header";
import { getT } from "@/lib/i18n-server";

/**
 * Not-found, inside the app rather than outside it.
 *
 * The root not-found.tsx renders on a bare page: no rail, no bell, no way
 * anywhere except one button. The commonest way to reach it is not a typo —
 * it is opening a link to something you archived, from a bookmark, an old
 * email, or the browser's own history. So it says where that thing went and
 * gives the two doors back, and because this file sits inside the (app) route
 * group it renders inside the Shell, which means the rail is still there even
 * if the copy fails somebody.
 */
export default async function AppNotFound() {
  const t = await getT();
  return (
    <PageShell>
      <PageHeader eyebrow={t("notFound.eyebrow")} title={t("notFound.title")} />
      <EmptyState
        icon={SearchXIcon}
        title={t("notFound.empty")}
        description={t("notFound.body")}
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link href="/archive">{t("notFound.archive")}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/">{t("notFound.today")}</Link>
            </Button>
          </div>
        }
      />
    </PageShell>
  );
}
