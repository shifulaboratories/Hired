import { Share2Icon } from "lucide-react";
import { PageHeader, PageShell } from "@/components/page-header";
import { requireUser } from "@/lib/auth";
import { ShareCapture } from "@/components/dashboard/share-capture";

export const dynamic = "force-dynamic";

/**
 * Where Android's Share menu lands when Hired is installed to the home
 * screen (manifest.ts declares the share target). A share sheet hands over a
 * title, some text and maybe a URL, and apps disagree about which field the
 * link goes in, so the link is looked for in all three. Nothing is written by
 * arriving here: the page shows what came in and waits for one tap, because a
 * GET that creates rows is one prefetch away from a duplicate.
 */
export default async function SharePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireUser();
  const params = await searchParams;
  const one = (key: string) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value) ?? "";
  };
  const shared = [one("url"), one("text"), one("title")].join(" ");
  const url = shared.match(/https?:\/\/[^\s]+/)?.[0] ?? "";

  return (
    <PageShell>
      <PageHeader
        eyebrow="Shared to Hired"
        title={url ? "Track this job?" : "Nothing to track"}
        description={
          url
            ? "It goes on your wishlist with the posting filled in. You can move it along from the board."
            : "The share didn't include a link. Open the posting in your browser and share it from there."
        }
      />
      {url ? (
        <ShareCapture url={url} />
      ) : (
        <div className="text-muted-foreground flex items-center gap-2 text-[13px]">
          <Share2Icon className="size-4" /> {shared.trim() || "Nothing came through."}
        </div>
      )}
    </PageShell>
  );
}
