import { Skeleton } from "@/components/ui/skeleton";
import { PageShell } from "@/components/page-header";
import { cn } from "@/lib/utils";

/**
 * What a screen looks like while the server is still answering.
 *
 * Every screen here is rendered on demand and none had a loading state, so a
 * click on Board or Me changed nothing until the whole page came back — fine on
 * a desk, a dead click on a train. The `loading.tsx` beside each screen renders
 * one of these: the real eyebrow and title, which are known before any data is,
 * and grey blocks in the shape of what is coming. Next prefetches it with the
 * link, so the click answers at once.
 *
 * It waits 120ms before showing (`.skeleton-delay`), so a navigation that is
 * fast anyway goes straight from one screen to the next without a grey flash.
 */
export type SkeletonShape = "today" | "board" | "grid" | "table" | "detail" | "settings" | "editor";

export function PageSkeleton({
  eyebrow,
  title,
  shape,
  wide = false,
}: {
  eyebrow: string;
  title?: string;
  shape: SkeletonShape;
  /** The board and the editor use the full width, like their pages do. */
  wide?: boolean;
}) {
  if (shape === "editor") return <EditorSkeleton />;
  return (
    <PageShell className={cn(wide && "max-w-none", shape === "settings" && "max-w-4xl")}>
      <div aria-busy="true" aria-live="polite" className="skeleton-delay">
        <span className="sr-only">Loading</span>
        <div className="mb-5">
          <div className="text-faint mb-1.5 text-[11px] font-medium tracking-[0.08em] uppercase">
            {eyebrow}
          </div>
          {title ? (
            <h1 className="text-[21px] leading-[1.2] font-semibold md:text-[24px]">{title}</h1>
          ) : (
            <Skeleton className="h-7 w-64" />
          )}
          <Skeleton className="mt-3 h-4 w-full max-w-xl" />
        </div>
        <Body shape={shape} />
      </div>
    </PageShell>
  );
}

function Body({ shape }: { shape: Exclude<SkeletonShape, "editor"> }) {
  switch (shape) {
    case "today":
      return (
        <>
          <Skeleton className="mb-5 h-9 w-52" />
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_22rem]">
            <div className="space-y-3">
              <Skeleton className="h-24" />
              {rows(5, "h-14")}
            </div>
            <div className="space-y-3">
              <Skeleton className="h-56" />
              <Skeleton className="h-40" />
            </div>
          </div>
        </>
      );
    case "board":
      return (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="h-8 w-full sm:w-64" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="ml-auto h-8 w-28" />
          </div>
          <div className="flex gap-3 overflow-hidden">
            {[3, 2, 1, 1].map((count, column) => (
              <div key={column} className="w-[16.5rem] shrink-0 space-y-2">
                <Skeleton className="h-5 w-24" />
                {Array.from({ length: count }, (_, card) => (
                  <Skeleton key={card} className="h-24" />
                ))}
              </div>
            ))}
          </div>
        </>
      );
    case "grid":
      return (
        <>
          <Skeleton className="mb-5 h-9 w-full max-w-lg" />
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 6 }, (_, index) => (
              <Skeleton key={index} className="h-36" />
            ))}
          </div>
        </>
      );
    case "table":
      return (
        <>
          <div className="mb-4 flex flex-wrap gap-2">
            <Skeleton className="h-8 w-48" />
            <Skeleton className="h-8 w-full sm:w-64" />
            <Skeleton className="ml-auto h-8 w-28" />
          </div>
          <div className="space-y-2">{rows(8, "h-11")}</div>
        </>
      );
    case "detail":
      return (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-4">
            <Skeleton className="h-9 w-full max-w-md" />
            <Skeleton className="h-40" />
            <Skeleton className="h-64" />
          </div>
          <div className="space-y-4">
            <Skeleton className="h-32" />
            <Skeleton className="h-48" />
          </div>
        </div>
      );
    case "settings":
      return (
        <>
          <Skeleton className="mb-6 h-9 w-full max-w-md" />
          <div className="space-y-4">
            <Skeleton className="h-16" />
            <Skeleton className="h-14" />
            <Skeleton className="h-28" />
          </div>
        </>
      );
  }
}

function rows(count: number, height: string) {
  return Array.from({ length: count }, (_, index) => <Skeleton key={index} className={height} />);
}

/** The resume editor: a toolbar, the form on the left, the paper on the right. */
function EditorSkeleton() {
  return (
    <div aria-busy="true" className="skeleton-delay flex min-h-[calc(100svh-4rem)] flex-col">
      <span className="sr-only">Loading</span>
      <div className="flex h-14 items-center gap-3 border-b px-4">
        <Skeleton className="h-5 w-48" />
        <Skeleton className="ml-auto h-8 w-24" />
        <Skeleton className="h-8 w-20" />
      </div>
      <div className="flex flex-1">
        <div className="hidden w-[26rem] shrink-0 space-y-3 border-r p-5 md:block">
          <Skeleton className="h-10" />
          <Skeleton className="h-48" />
          <Skeleton className="h-12" />
          <Skeleton className="h-12" />
        </div>
        <div className="bg-muted/30 flex flex-1 justify-center p-6">
          <Skeleton className="aspect-[8.5/11] w-full max-w-[40rem] rounded-sm" />
        </div>
      </div>
    </div>
  );
}
