"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ExternalLinkIcon, LoaderCircleIcon } from "lucide-react";
import { toast } from "sonner";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Button } from "@/components/ui/button";
import { getApplicationForPanelAction } from "@/server/actions";
import { useT } from "@/components/locale";

// The side panel's body is the biggest component on the board and nobody sees
// it until a card is opened, so it loads after the board rather than with it.
const loadDetail = () =>
  import("@/components/pipeline/application-detail").then((module) => module.ApplicationDetail);
const ApplicationDetail = dynamic(loadDetail, { ssr: false });

type Payload = Awaited<ReturnType<typeof getApplicationForPanelAction>>;

/**
 * Prefetch on intent: resting the pointer on a card, or tabbing to it, starts
 * loading its panel, so a click usually finds it already there.
 *
 * Three limits, all because the read is a server action and Next runs a
 * client's actions one at a time. A prefetch waits out a short hover first, so
 * sweeping the mouse across a column asks for nothing; only one is in flight at
 * once, so a drag that follows it waits behind one read at most; and a fetched
 * panel is only trusted for a few seconds, so it cannot show a stage or a note
 * that has since changed.
 */
const HOVER_INTENT_MS = 120;
const PREFETCH_FRESH_MS = 15_000;
const APPLICATION_LINK = /^\/applications\/([^/?#]+)$/;

const OpenApplication = createContext<((id: string) => void) | null>(null);

/** Opens the panel. Null outside the provider, so a card can fall back to a link. */
export function useOpenApplication() {
  return useContext(OpenApplication);
}

/**
 * The application detail, over the board instead of instead of it.
 *
 * Opening a card used to replace the whole page, which meant losing your place
 * on the board every time you glanced at something — and the board is the thing
 * you are working from. The panel keeps the board underneath and behind it.
 *
 * The data is fetched when the panel opens rather than shipped with every card:
 * a board of thirty applications would otherwise send thirty job descriptions
 * and thirty activity timelines to the browser to show none of them.
 * `/applications/[id]` stays a real page, so links from the calendar, a
 * company or an email still work.
 */
export function ApplicationPanelProvider({ children }: { children: React.ReactNode }) {
  const [id, setId] = useState<string | null>(null);
  const [data, setData] = useState<Payload | null>(null);
  // Bumped to re-run the fetch below. router.refresh() cannot do it: the
  // panel's contents come from a server ACTION held in this component's state,
  // not from the route, so refreshing the page underneath leaves everything
  // here on the snapshot taken when it opened.
  const [nonce, setNonce] = useState(0);
  const router = useRouter();
  const t = useT();
  const prefetched = useRef(new Map<string, { at: number; payload: Promise<Payload> }>());
  const inFlight = useRef(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hovering = useRef<string | null>(null);

  const open = useCallback((next: string) => {
    setId(next);
    setData(null);
  }, []);

  const reload = useCallback(() => {
    // A reload is asked for because something changed: nothing prefetched
    // before it can be trusted.
    prefetched.current.clear();
    setNonce((value) => value + 1);
  }, []);

  const prefetch = useCallback((target: string) => {
    const known = prefetched.current.get(target);
    if (known && Date.now() - known.at < PREFETCH_FRESH_MS) return;
    if (inFlight.current) return;
    inFlight.current = true;
    void loadDetail();
    const payload = getApplicationForPanelAction(target);
    // A failed prefetch is forgotten rather than reported: the click will ask
    // again and say what went wrong then.
    payload.catch(() => prefetched.current.delete(target)).finally(() => {
      inFlight.current = false;
    });
    prefetched.current.set(target, { at: Date.now(), payload });
  }, []);

  /** The application a pointer or focus event landed on, from its card's link. */
  const intent = useCallback(
    (event: React.SyntheticEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      const match = link?.getAttribute("href")?.match(APPLICATION_LINK);
      const target = match ? decodeURIComponent(match[1]) : null;
      // Moving within one card fires this for every child it crosses; only a
      // change of card restarts the wait.
      if (target === hovering.current && event.type !== "focus") return;
      hovering.current = target;
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
      hoverTimer.current = null;
      if (!target) return;
      if (event.type === "focus") prefetch(target);
      else hoverTimer.current = setTimeout(() => prefetch(target), HOVER_INTENT_MS);
    },
    [prefetch],
  );

  useEffect(
    () => () => {
      if (hoverTimer.current) clearTimeout(hoverTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!id) return;
    let live = true;
    const known = prefetched.current.get(id);
    const fresh = known && Date.now() - known.at < PREFETCH_FRESH_MS;
    prefetched.current.delete(id);
    (fresh ? known.payload : getApplicationForPanelAction(id))
      .then((payload) => {
        if (live) setData(payload);
      })
      .catch((error) => {
        if (!live) return;
        toast.error(error instanceof Error ? error.message : t("application.openFailed"));
        setId(null);
      });
    return () => {
      live = false;
    };
  }, [id, nonce, t]);

  return (
    <OpenApplication.Provider value={open}>
      {/* display: contents, so listening here changes no layout. The cards
          already link to /applications/<id>; that link is how a hover is
          matched to an application without touching the board or the list. */}
      <div className="contents" onPointerOver={intent} onFocus={intent}>
        {children}
      </div>
      <Sheet
        open={id !== null}
        onOpenChange={(next) => {
          if (next) return;
          setId(null);
          setData(null);
          // The board behind may be stale — a stage moved, a note logged.
          router.refresh();
        }}
      >
        <SheetContent className="p-5 sm:p-6">
          {data ? (
            <>
              <SheetTitle className="sr-only">
                {data.application.company} — {data.application.roleTitle}
              </SheetTitle>
              <SheetDescription className="sr-only">{t("application.panelDescription")}</SheetDescription>

              {/* The company's CRM link lives inside ApplicationDetail now,
                  under the role title, so the page and the panel agree. */}
              <div className="mb-3 flex items-center gap-2">
                <Button asChild variant="ghost" size="xs" className="text-muted-foreground -ml-1.5">
                  <Link href={`/applications/${data.application.id}`}>
                    <ExternalLinkIcon /> {t("application.openAsPage")}
                  </Link>
                </Button>
              </div>

              <ApplicationDetail
                application={data.application}
                activities={data.activities}
                contacts={data.contacts}
                tasks={data.tasks}
                offers={data.offers}
                interviews={data.interviews}
                letters={data.letters}
                resumes={data.resumes}
                tagOptions={data.tagOptions}
                lossOptions={data.lossOptions}
                fieldValues={data.fieldValues}
                company={data.company}
                companies={data.companies}
                resumePreview={data.resumePreview}
                logos={data.logos}
                googleAccess={data.googleAccess}
                onServerChange={reload}
              />
            </>
          ) : (
            <div className="flex h-full items-center justify-center">
              <SheetTitle className="sr-only">{t("application.loadingPanel")}</SheetTitle>
              <LoaderCircleIcon className="text-faint size-5 animate-spin" />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </OpenApplication.Provider>
  );
}
