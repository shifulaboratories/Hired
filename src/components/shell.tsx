"use client";

import Link from "next/link";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { motion } from "framer-motion";
import {
  ArrowUpRightIcon,
  BookOpenIcon,
  CircleUserRoundIcon,
  Building2Icon,
  ChevronDownIcon,
  FileTextIcon,
  KanbanIcon,
  ListChecksIcon,
  Trash2Icon,
  LogOutIcon,
  MenuIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  SearchIcon,
  SparklesIcon,
  SettingsIcon,
  ShieldIcon,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { SHORTCUTS, useKeyboardNav } from "@/hooks/use-keyboard-nav";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HiredMark } from "@/components/hired-mark";

// The palette and the assistant are closed on every page load and opened by a
// key or a click, so their code arrives just after the page rather than being
// part of what every screen waits for. Same components, same behaviour.
const CommandPalette = dynamic(
  () => import("@/components/command-palette").then((module) => module.CommandPalette),
  { ssr: false },
);
const AssistantDrawer = dynamic(
  () => import("@/components/assistant/assistant-drawer").then((module) => module.AssistantDrawer),
  { ssr: false },
);
import { Notifications, type Notice } from "@/components/notifications";
import { AskContext } from "@/components/assistant/ask";
import { UserAvatar } from "@/components/user-avatar";
import { logoutAction } from "@/server/actions";
import { MANUAL_URL } from "@/lib/links";
import { useT } from "@/components/locale";
import type { MessageKey } from "@/lib/i18n";

// Navigation only. Settings and Admin are account actions, so they live in the
// profile menu at the top right rather than in the rail.
//
// The words here are the ones the welcome tour teaches, and they were not.
// The tour's second card says "every job you apply to is a card, drag it along"
// — and then the rail read "Pipeline", a word the tour never uses, next to
// "CRM", a three-letter acronym this audience has never met. Labels only: the
// routes stay /applications and /crm, so every link, saved view and bookmark
// still works, and the command palette carries the old words as search aliases
// for anyone who does know them.
//
// CRM is the one entry with children: it is two peer screens (companies and
// people), and reaching the second one used to require landing on the first
// and finding the tabs. The rail names both — but folded away until asked for,
// because a permanently open branch makes a five-item rail read as seven and
// buries Pipeline. The parent is still a link to /crm; the chevron beside it is
// what opens the branch. In the collapsed rail the children fold into the
// icon's tooltip-covered single link, and the tabs on the page take over.
//
// Five places, December 2026. The rail had grown to Today, Me, Resumes,
// People and Board, with Settings hidden in the avatar menu — five entries
// that were really three subjects split along the wrong seams. Now it is the
// subjects themselves: Today (what you owe), Search (the board and everyone on
// it), Documents (what you send), Me (what you have done) and Settings. Every
// old address still works; only the grouping moved, and the palette keeps the
// old words as aliases.
type NavChild = { href: string; /** A key in src/lib/i18n/en.ts. */ label: MessageKey; match: (path: string, tab: string | null) => boolean };
type NavItem = {
  href: string;
  /** A key in src/lib/i18n/en.ts, rendered through useT. */
  label: MessageKey;
  icon: typeof KanbanIcon;
  /** Whether the page on screen belongs to this place. */
  match: (path: string, tab: string | null) => boolean;
  children?: NavChild[];
};

const DOCUMENT_TABS = ["resumes", "letters"];

export const NAV: NavItem[] = [
  { href: "/", label: "nav.today", icon: ListChecksIcon, match: (path) => path === "/" },
  {
    href: "/applications",
    label: "nav.search",
    icon: KanbanIcon,
    match: (path) => path.startsWith("/applications") || path.startsWith("/crm"),
    children: [
      { href: "/applications", label: "nav.board", match: (path) => path.startsWith("/applications") },
      { href: "/crm/companies", label: "nav.companies", match: (path) => path.startsWith("/crm/companies") || path === "/crm" },
      { href: "/crm/contacts", label: "nav.contacts", match: (path) => path.startsWith("/crm/contacts") },
    ],
  },
  {
    href: "/me?tab=resumes",
    label: "nav.documents",
    icon: FileTextIcon,
    match: (path, tab) =>
      path.startsWith("/resumes") || path.startsWith("/letters") || (path === "/me" && DOCUMENT_TABS.includes(tab ?? "")),
    children: [
      {
        href: "/me?tab=resumes",
        label: "nav.resumes",
        match: (path, tab) => path.startsWith("/resumes") || (path === "/me" && tab === "resumes"),
      },
      {
        href: "/me?tab=letters",
        label: "nav.letters",
        match: (path, tab) => path.startsWith("/letters") || (path === "/me" && tab === "letters"),
      },
    ],
  },
  {
    href: "/me",
    label: "nav.me",
    icon: CircleUserRoundIcon,
    match: (path, tab) => path.startsWith("/me") && !DOCUMENT_TABS.includes(tab ?? ""),
  },
  {
    href: "/settings",
    label: "nav.settings",
    icon: SettingsIcon,
    match: (path) => path.startsWith("/settings") || path.startsWith("/archive"),
  },
];

// The rail remembers whether you collapsed it. Read after mount so the server
// and the first client render agree.
const COLLAPSE_KEY = "hired:sidebar-collapsed";

/** Which nav branches are open. Same reasoning as the rail's own collapse. */
const BRANCH_KEY = "hired:nav-open-branches";

export type ShellUser = { name: string; email: string; role: string; photo: string };

export function Shell({
  children,
  notices,
  user,
  assistant,
}: {
  children: React.ReactNode;
  notices: Notice[];
  user: ShellUser;
  /**
   * Whether an admin has put an API key in. False is the default and means the
   * button below is never rendered — an instance whose people connect their own
   * client should look exactly as it did before this feature landed, and a
   * disabled control that explains itself is still a control they did not want.
   */
  assistant: boolean;
}) {
  const canAdmin = user.role === "ADMIN" || user.role === "SUPER_ADMIN";
  const t = useT();
  const pathname = usePathname();
  const [paletteOpen, setPaletteOpen] = useState(false);
  // j/k through a list, / to search, n to create, ? for the sheet. One
  // implementation for every screen: a row opts in by tagging its link.
  const { showHelp, setShowHelp } = useKeyboardNav();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  // A request another screen handed over ("mine this role"), waiting in the
  // drawer's box for them to read and send.
  const [askSeed, setAskSeed] = useState<string | null>(null);
  const ask = useCallback((message: string) => {
    setAskSeed(message);
    setAskOpen(true);
  }, []);
  const [collapsed, setCollapsed] = useState(false);
  const [openBranches, setOpenBranches] = useState<string[]>([]);
  const prefetchOnIntent = useNavIntentPrefetch();

  // Navigating is the reason the drawer was opened, so arriving closes it.
  useEffect(() => {
    setDrawerOpen(false);
  }, [pathname]);

  useEffect(() => {
    setCollapsed(window.localStorage.getItem(COLLAPSE_KEY) === "1");
    try {
      const stored = JSON.parse(window.localStorage.getItem(BRANCH_KEY) ?? "[]");
      if (Array.isArray(stored)) setOpenBranches(stored.filter((v) => typeof v === "string"));
    } catch {
      // A corrupt value is not worth a broken sidebar; start closed.
    }
  }, []);

  const toggleBranch = (href: string) => {
    setOpenBranches((current) => {
      const next = current.includes(href)
        ? current.filter((value) => value !== href)
        : [...current, href];
      window.localStorage.setItem(BRANCH_KEY, JSON.stringify(next));
      return next;
    });
  };

  /**
   * Being inside a branch opens it, whatever was stored. Landing on
   * /crm/contacts from a link and finding the rail insisting Contacts is
   * hidden would be the rail arguing with the page.
   */
  const branchOpen = (href: string) => openBranches.includes(href) || isActive(href);

  const toggleCollapsed = () => {
    setCollapsed((value) => {
      const next = !value;
      window.localStorage.setItem(COLLAPSE_KEY, next ? "1" : "0");
      return next;
    });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "k" && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        setPaletteOpen((open) => !open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Which place the screen belongs to. Documents and Me split /me by its tab,
  // so the tab is part of the answer.
  const search = useSearchParams();
  const tab = search.get("tab");
  const itemFor = (href: string) => NAV.find((item) => item.href === href);
  const isActive = (href: string) => itemFor(href)?.match(pathname, tab) ?? false;
  const childActive = (child: NavChild) => child.match(pathname, tab);

  return (
    <AskContext.Provider value={assistant ? ask : null}>
      <div className="flex min-h-svh">
        {/* The first thing Tab reaches, so a keyboard does not walk the whole
            rail on every screen. Invisible until focused. */}
        <a
          href="#main"
          className="bg-primary text-primary-foreground sr-only z-50 rounded-control px-3 py-2 text-[13px] font-medium focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
        >
          {t("shell.skip")}
        </a>
        {/* Rail */}
        <aside
          className={cn(
            "bg-sidebar sticky top-0 z-30 hidden h-svh shrink-0 flex-col border-r transition-[width] duration-200 md:flex",
            collapsed ? "w-[4.5rem]" : "w-[15rem]",
          )}
        >
          <div
            className={cn(
              "flex h-16 items-center gap-2.5",
              collapsed ? "justify-center px-2" : "px-5",
            )}
          >
            {collapsed ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={toggleCollapsed}
                    aria-label={t("shell.expand")}
                    className="hover:bg-accent group relative flex size-9 items-center justify-center rounded-lg transition-colors"
                  >
                    <HiredMark size={26} className="transition-opacity group-hover:opacity-0" />
                    <PanelLeftOpenIcon className="text-muted-foreground absolute size-4 opacity-0 transition-opacity group-hover:opacity-100" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">{t("shell.expand")}</TooltipContent>
              </Tooltip>
            ) : (
              <>
                <HiredMark size={26} className="shrink-0" />
                <div className="min-w-0 leading-tight">
                  <div className="truncate text-[15px] font-semibold tracking-tight">Hired</div>
                  {/* 10.5px, not 11px: the line is five pixels too wide for this
                      rail at 11 and ellipsises to "on the rec…", and a clipped
                      tagline is worse than a slightly smaller one. */}
                  <div className="text-muted-foreground truncate text-[10.5px] tracking-[-0.004em]">
                    Your career, on the record
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="text-muted-foreground -mr-1.5 ml-auto"
                  onClick={toggleCollapsed}
                  aria-label={t("shell.collapse")}
                >
                  <PanelLeftCloseIcon />
                </Button>
              </>
            )}
          </div>

          <div className={cn("pb-2", collapsed ? "px-2" : "px-3")}>
            {collapsed ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    onClick={() => setPaletteOpen(true)}
                    className="text-muted-foreground hover:text-foreground hover:bg-accent bg-card flex w-full items-center justify-center rounded-md border py-2 transition-colors"
                    aria-label={t("shell.search")}
                  >
                    <SearchIcon className="size-4" />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="right">{t("shell.search")} · ⌘K</TooltipContent>
              </Tooltip>
            ) : (
              <button
                onClick={() => setPaletteOpen(true)}
                className="text-muted-foreground hover:text-foreground hover:bg-accent bg-card flex w-full items-center gap-2 rounded-md border px-3 py-1.5 text-[13px] transition-colors"
              >
                <SearchIcon className="size-3.5" />
                <span>{t("shell.search")}…</span>
                <kbd className="bg-muted text-muted-foreground ml-auto rounded px-1.5 py-0.5 font-mono text-[10px]">
                  ⌘K
                </kbd>
              </button>
            )}
          </div>

          <nav
            className={cn("flex flex-1 flex-col gap-0.5", collapsed ? "px-2" : "px-3")}
            onPointerOver={prefetchOnIntent}
            onFocus={prefetchOnIntent}
          >
            {NAV.map((item) => {
              const active = isActive(item.href);
              const link = (
                <Link
                  href={item.href}
                  aria-label={t(item.label)}
                  className={cn(
                    "group relative flex items-center rounded-lg py-2 text-sm font-medium transition-colors",
                    collapsed ? "justify-center px-2" : "gap-3 px-3",
                    active ? "text-foreground" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {active && (
                    <motion.span
                      layoutId="nav-active"
                      className="bg-accent absolute inset-0 rounded-lg"
                      transition={{ type: "spring", stiffness: 380, damping: 32 }}
                    />
                  )}
                  <item.icon
                    className={cn(
                      "relative size-4 shrink-0 transition-colors",
                      active ? "text-primary" : "group-hover:text-foreground",
                    )}
                  />
                  {!collapsed && <span className="relative">{t(item.label)}</span>}
                </Link>
              );

              if (collapsed) {
                return (
                  <Tooltip key={item.href}>
                    <TooltipTrigger asChild>{link}</TooltipTrigger>
                    <TooltipContent side="right">{t(item.label)}</TooltipContent>
                  </Tooltip>
                );
              }

              if (!item.children) return <div key={item.href}>{link}</div>;

              const open = branchOpen(item.href);
              const branchId = `nav-branch-${item.href.replace(/\W/g, "")}`;
              return (
                <div key={item.href} className="flex flex-col gap-0.5">
                  {/* The chevron sits over the link rather than inside it: a
                      button nested in an anchor is invalid, and the parent has to
                      stay a real link — clicking CRM should go to CRM, not just
                      unfold it. */}
                  <div className="relative">
                    {link}
                    <button
                      type="button"
                      onClick={() => toggleBranch(item.href)}
                      aria-expanded={open}
                      aria-controls={branchId}
                      aria-label={`${open ? "Hide" : "Show"} ${t(item.label)} sections`}
                      className="text-faint hover:bg-accent hover:text-foreground absolute inset-y-1 right-1 flex w-7 items-center justify-center rounded-md transition-colors"
                    >
                      <ChevronDownIcon
                        className={cn(
                          "size-3.5 transition-transform duration-200",
                          open && "rotate-180",
                        )}
                      />
                    </button>
                  </div>

                  <div id={branchId} hidden={!open} className="flex flex-col gap-0.5">
                    {item.children.map((child) => {
                      const here = childActive(child);
                      return (
                        <Link
                          key={child.href}
                          href={child.href}
                          aria-current={here ? "page" : undefined}
                          className={cn(
                            // Indented to sit under the parent's label, not its icon,
                            // so the hierarchy reads at a glance.
                            "ml-[2.4rem] flex items-center rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
                            here
                              ? "bg-accent/70 text-foreground"
                              : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {t(child.label)}
                        </Link>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Top bar */}
          <header className="glass sticky top-0 z-20 flex h-16 items-center gap-2 border-b px-4 md:px-7">
            <div className="flex min-w-0 items-center gap-2 md:hidden">
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-9"
                onClick={() => setDrawerOpen(true)}
                aria-label={t("shell.openMenu")}
              >
                <MenuIcon />
              </Button>
              {/* Five unlabelled icons told you nothing about where you were.
                  The drawer holds the navigation; the bar just names the page. */}
              <span className="truncate text-[15px] font-semibold tracking-tight">
                {(() => { const here = NAV.find((item) => isActive(item.href)); return here ? t(here.label) : "Hired"; })()}
              </span>
            </div>

            <div className="ml-auto flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="icon-sm"
                className="size-9 md:hidden"
                onClick={() => setPaletteOpen(true)}
                aria-label={t("shell.search")}
              >
                <SearchIcon />
              </Button>
              {/* One button, beside the bell. Not a nav item: this is something
                  you ask while looking at a screen, not a place you go. */}
              {assistant && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  className="size-9"
                  onClick={() => setAskOpen(true)}
                  aria-label={t("shell.ask")}
                >
                  <SparklesIcon />
                </Button>
              )}
              <Notifications items={notices} />
              <ProfileMenu user={user} canAdmin={canAdmin} />
            </div>
          </header>

          <MobileNav
            open={drawerOpen}
            onOpenChange={setDrawerOpen}
            isActive={isActive}
            canAdmin={canAdmin}
            branchOpen={branchOpen}
            onToggleBranch={toggleBranch}
            onSearch={() => {
              setDrawerOpen(false);
              setPaletteOpen(true);
            }}
          />

          <main id="main" tabIndex={-1} className="min-w-0 flex-1 outline-none">{children}</main>
        </div>

        <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />

        {assistant && (
          <AssistantDrawer
            open={askOpen}
            onOpenChange={setAskOpen}
            seed={askSeed}
            onSeedTaken={() => setAskSeed(null)}
          />
        )}

        <Dialog open={showHelp} onOpenChange={setShowHelp}>
          <DialogContent className="max-w-sm">
            <DialogHeader>
              <DialogTitle>{t("shell.keyboard")}</DialogTitle>
              <DialogDescription className="sr-only">
                The keys this app answers to.
              </DialogDescription>
            </DialogHeader>
            <ul className="space-y-2">
              {SHORTCUTS.map((shortcut) => (
                <li key={shortcut.keys} className="flex items-center gap-3 text-[13px]">
                  <kbd className="bg-inset rounded-control min-w-14 px-1.5 py-0.5 text-center font-mono text-[11.5px]">
                    {shortcut.keys}
                  </kbd>
                  <span className="text-muted-foreground">{shortcut.what}</span>
                </li>
              ))}
            </ul>
          </DialogContent>
        </Dialog>
      </div>
    </AskContext.Provider>
  );
}

/**
 * The phone's navigation. Everything the desktop rail holds, plus the account
 * links that live in the profile menu — because on a phone the profile menu is
 * a 28px avatar and "where is Settings" should not depend on finding it.
 *
 * Every link closes it on tap. The pathname effect above is still the backstop,
 * but it only fires once the server has answered — so on a slow connection a
 * tap looked like nothing had happened, with the menu sitting on top of the
 * screen it was navigating to.
 */
function MobileNav({
  open,
  onOpenChange,
  isActive,
  canAdmin,
  onSearch,
  branchOpen,
  onToggleBranch,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isActive: (href: string) => boolean;
  canAdmin: boolean;
  onSearch: () => void;
  /** Shared with the rail so the drawer and the sidebar never disagree. */
  branchOpen: (href: string) => boolean;
  onToggleBranch: (href: string) => void;
}) {
  const t = useT();
  // One Docs, and it is the manual. The in-app page that used to sit beside it
  // said the same things from the same tools array, and the menu should not ask
  // anybody to pick between two answers to one question. It lives on another
  // origin, so it opens in its own tab and the arrow says so.
  const secondary = [
    { href: "/archive", label: "nav.archive" as MessageKey, icon: Trash2Icon, external: false },
    { href: MANUAL_URL, label: "nav.docs" as MessageKey, icon: BookOpenIcon, external: true },
    ...(canAdmin
      ? [{ href: "/settings/admin", label: "nav.admin" as MessageKey, icon: ShieldIcon, external: false }]
      : []),
  ];

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" showClose={false} className="gap-0 p-0 md:hidden">
        <SheetTitle className="sr-only">{t("shell.menu")}</SheetTitle>

        <div className="flex h-16 items-center gap-2.5 px-5">
          <HiredMark size={26} className="shrink-0" />
          <div className="min-w-0 leading-tight">
            <div className="truncate text-[15px] font-semibold tracking-tight">Hired</div>
            <div className="text-muted-foreground truncate text-[10.5px] tracking-[-0.004em]">
              Your career, on the record
            </div>
          </div>
        </div>

        <div className="px-3 pb-2">
          <button
            onClick={onSearch}
            className="text-muted-foreground hover:text-foreground hover:bg-accent bg-card flex h-11 w-full items-center gap-2 rounded-md border px-3 text-[14px] transition-colors"
          >
            <SearchIcon className="size-4" />
            <span>{t("shell.search")}…</span>
          </button>
        </div>

        <nav className="flex flex-col gap-0.5 px-3">
          {NAV.map((item) => {
            const active = isActive(item.href);
            const open = item.children ? branchOpen(item.href) : false;
            const branchId = `drawer-branch-${item.href.replace(/\W/g, "")}`;
            return (
              <div key={item.href} className="flex flex-col gap-0.5">
                <div className="relative">
                  <Link
                    href={item.href}
                    onClick={() => onOpenChange(false)}
                    className={cn(
                      "flex h-11 items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition-colors",
                      active ? "bg-accent text-foreground" : "text-muted-foreground",
                      item.children && "pr-12",
                    )}
                  >
                    <item.icon className={cn("size-4 shrink-0", active && "text-primary")} />
                    <span>{t(item.label)}</span>
                  </Link>
                  {item.children && (
                    <button
                      type="button"
                      onClick={() => onToggleBranch(item.href)}
                      aria-expanded={open}
                      aria-controls={branchId}
                      aria-label={`${open ? "Hide" : "Show"} ${t(item.label)} sections`}
                      className="text-faint hover:text-foreground absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-lg transition-colors"
                    >
                      <ChevronDownIcon
                        className={cn(
                          "size-4 transition-transform duration-200",
                          open && "rotate-180",
                        )}
                      />
                    </button>
                  )}
                </div>

                {item.children && (
                  <div id={branchId} hidden={!open} className="flex flex-col gap-0.5">
                    {item.children.map((child) => (
                      <Link
                        key={child.href}
                        href={child.href}
                        onClick={() => onOpenChange(false)}
                        className="text-muted-foreground ml-10 flex h-9 items-center rounded-lg px-3 text-[13px] font-medium transition-colors"
                      >
                        {t(child.label)}
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="mt-auto flex flex-col gap-0.5 border-t px-3 py-3">
          {secondary.map((item) => {
            const className =
              "text-muted-foreground flex h-11 items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition-colors";
            const body = (
              <>
                <item.icon className="size-4 shrink-0" />
                <span>{t(item.label)}</span>
                {item.external && <ArrowUpRightIcon className="ml-auto size-3.5 shrink-0" />}
              </>
            );
            return item.external ? (
              <a
                key={item.href}
                href={item.href}
                target="_blank"
                rel="noreferrer"
                className={className}
              >
                {body}
              </a>
            ) : (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => onOpenChange(false)}
                className={className}
              >
                {body}
              </Link>
            );
          })}
          <form action={logoutAction}>
            <button
              type="submit"
              className="text-muted-foreground flex h-11 w-full items-center gap-3 rounded-lg px-3 text-[14px] font-medium transition-colors"
            >
              <LogOutIcon className="size-4 shrink-0" />
              <span>{t("shell.signOut")}</span>
            </button>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}

function ProfileMenu({ user, canAdmin }: { user: ShellUser; canAdmin: boolean }) {
  const t = useT();
  const roleLabel = t(user.role === "SUPER_ADMIN" ? "role.owner" : canAdmin ? "role.admin" : "role.member");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          className="hover:bg-accent touch-target flex items-center gap-2 rounded-full border bg-card py-1 pl-1 pr-2.5 transition-colors"
          aria-label={t("shell.accountMenu")}
        >
          <UserAvatar name={user.name} email={user.email} photo={user.photo} size={28} />
          <span className="hidden max-w-[10rem] truncate text-[13px] font-medium sm:block">
            {user.name || user.email}
          </span>
          <ChevronDownIcon className="text-muted-foreground size-3.5" />
        </button>
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-60">
        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <UserAvatar name={user.name} email={user.email} photo={user.photo} size={32} />
          <div className="min-w-0">
            <div className="truncate text-[13px] font-medium">{user.name || user.email}</div>
            <div className="text-muted-foreground truncate text-[11px]">{user.email}</div>
          </div>
        </div>
        <div className="text-muted-foreground px-2 pb-1.5 text-[11px]">{roleLabel}</div>

        <DropdownMenuSeparator />

        {/* Docs is docs.hired.tools. It is on another origin, hence the arrow
            and the tab; the skills it used to carry are on Settings, because
            those files are served by this instance and nothing else can. */}
        <DropdownMenuItem asChild>
          <Link href="/archive">
            <Trash2Icon /> {t("nav.archive")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <a href={MANUAL_URL} target="_blank" rel="noreferrer">
            <BookOpenIcon /> {t("nav.docs")}
            <ArrowUpRightIcon className="text-muted-foreground ml-auto size-3.5" />
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <Link href="/settings">
            <SettingsIcon /> {t("nav.settings")}
          </Link>
        </DropdownMenuItem>
        {canAdmin && (
          <DropdownMenuItem asChild>
            <Link href="/settings/admin">
              <ShieldIcon /> {t("nav.admin")}
            </Link>
          </DropdownMenuItem>
        )}

        <DropdownMenuSeparator />

        <form action={logoutAction}>
          <DropdownMenuItem asChild>
            <button type="submit" className="w-full">
              <LogOutIcon /> {t("shell.signOut")}
            </button>
          </DropdownMenuItem>
        </form>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Load a screen's data while the pointer rests on its sidebar link.
 *
 * Next prefetches a link as it scrolls into view, but for a dynamic screen that
 * only fetches the loading skeleton, so every click still waited on the server.
 * Resting on a link for a moment now fetches the whole screen, and a click
 * within thirty seconds (staleTimes.static in next.config.ts) shows it at once.
 * The wait is so that sweeping the mouse down the rail does not render eight
 * screens; each link is asked for at most once per thirty seconds.
 */
function useNavIntentPrefetch() {
  const router = useRouter();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const current = useRef<string | null>(null);
  const fetchedAt = useRef(new Map<string, number>());

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return useCallback(
    (event: React.SyntheticEvent) => {
      const href = (event.target as Element | null)?.closest?.("a[href]")?.getAttribute("href") ?? null;
      const local = href && href.startsWith("/") && !href.startsWith("//") ? href : null;
      if (local === current.current && event.type !== "focus") return;
      current.current = local;
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (!local || local === window.location.pathname + window.location.search) return;
      const go = () => {
        const last = fetchedAt.current.get(local) ?? 0;
        if (Date.now() - last < 30_000) return;
        fetchedAt.current.set(local, Date.now());
        router.prefetch(local, { kind: PrefetchKind.FULL });
      };
      if (event.type === "focus") go();
      else timer.current = setTimeout(go, 100);
    },
    [router],
  );
}

