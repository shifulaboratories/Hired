import { planAllows } from "@/lib/data/plan";
import { FEATURE_REFUSAL } from "@/lib/plan";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { chromium, type Browser, type BrowserContext } from "playwright-core";

/**
 * Server-side PDF rendering.
 *
 * The print page at /print/[id] stays exactly as it was — it is why the output
 * is real selectable text rather than an image, and it is the fallback whenever
 * this module reports itself unavailable. All this does is drive a headless
 * browser to that same page and capture the bytes, so there is one renderer,
 * not two, and a PDF can never drift from what the editor shows.
 *
 * `playwright-core` is deliberate: unlike `playwright` it downloads no browser
 * on install, so adding it cannot slow or break a deploy. It uses whatever
 * Chromium the host already has. If there is none, `pdfRenderer()` returns
 * `{ available: false }` and every caller falls back to the print dialog — the
 * app is never worse off than before this file existed.
 */

/**
 * Where a Chromium might live. PDF_CHROMIUM_PATH is checked first so a host
 * with an unusual layout can point at one; it is not required anywhere, and
 * self-hosting still needs only DATABASE_URL.
 */
const CANDIDATE_PATHS = [
  process.env.PDF_CHROMIUM_PATH,
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/opt/pw-browsers/chromium/chrome-linux/chrome",
  "/root/.cache/ms-playwright/chromium/chrome-linux/chrome",
];

/** Resolved once per process; finding it is a handful of stat calls. */
let cachedPath: string | null | undefined;

export function chromiumPath(): string | null {
  if (cachedPath !== undefined) return cachedPath;

  for (const candidate of CANDIDATE_PATHS) {
    if (candidate && existsSync(candidate)) {
      cachedPath = candidate;
      return cachedPath;
    }
  }

  // Playwright's own install lays browsers out under a versioned directory.
  const roots = [process.env.PLAYWRIGHT_BROWSERS_PATH, "/root/.cache/ms-playwright"].filter(
    Boolean,
  ) as string[];
  for (const root of roots) {
    for (const suffix of ["chrome-linux/chrome", "chrome-linux/headless_shell"]) {
      // A glob would need a directory read; a few explicit probes are cheaper
      // and this only ever runs once.
      for (const version of ["", "-1194", "-1180", "-1160", "-1148"]) {
        const candidate = `${root}/chromium${version}/${suffix}`;
        if (existsSync(candidate)) {
          cachedPath = candidate;
          return cachedPath;
        }
      }
    }
  }

  cachedPath = null;
  return cachedPath;
}

export function pdfRenderingAvailable() {
  return chromiumPath() !== null;
}

export type PdfResult = {
  bytes: Buffer;
  /** Page count, read back off the produced file rather than estimated. */
  pages: number;
};

/**
 * One Chromium per process, kept warm between renders.
 *
 * Launching a browser is most of what a PDF used to cost: on a small container
 * it is a second or two before the page is even requested, paid again on every
 * click. Each render still gets its own browser CONTEXT — its own cookie jar —
 * so one person's session never shares a jar with another's; only the process
 * is reused. The browser closes itself after a quiet spell so an instance that
 * renders one PDF a week does not keep a few hundred megabytes resident for it.
 *
 * Process memory, not a store: nothing here is needed for correctness, a
 * restart costs one cold launch, and two replicas each warm their own. That is
 * the same bargain as the transport's statelessness rule, which is about
 * requests depending on each other, not about a process remembering a binary.
 */
const IDLE_CLOSE_MS = 3 * 60_000;
let browserPromise: Promise<Browser> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let inFlight = 0;

async function warmBrowser(executablePath: string): Promise<Browser> {
  if (idleTimer) {
    clearTimeout(idleTimer);
    idleTimer = null;
  }
  if (!browserPromise) {
    const launching = chromium.launch({
      executablePath,
      // --no-sandbox is required in containers, which is where this runs.
      args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
    });
    browserPromise = launching;
    launching
      .then((browser) =>
        browser.on("disconnected", () => {
          if (browserPromise === launching) browserPromise = null;
        }),
      )
      .catch(() => {
        if (browserPromise === launching) browserPromise = null;
      });
  }
  return browserPromise;
}

function releaseBrowser() {
  inFlight -= 1;
  if (inFlight > 0 || idleTimer) return;
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (inFlight > 0) return;
    const closing = browserPromise;
    browserPromise = null;
    closing?.then((browser) => browser.close()).catch(() => {});
  }, IDLE_CLOSE_MS);
  // Never the thing that keeps a process alive on its way down.
  idleTimer.unref?.();
}

/**
 * The last few PDFs, keyed by what was rendered.
 *
 * `export_resume_pdf` renders to say how many pages there are and hands back a
 * download link, and the download renders again; the editor's Download button
 * is pressed twice by anybody who closed the first file. The key is a hash of
 * everything the print page reads — the caller builds it — so an edit makes a
 * new key and a stale PDF can never be served. Small and short-lived on
 * purpose: a cache of documents is a copy of people's documents, and this one
 * forgets them in minutes.
 */
const CACHE_TTL_MS = 10 * 60_000;
const CACHE_MAX_ENTRIES = 24;
const pdfCache = new Map<string, { result: PdfResult; at: number }>();

function cached(key: string | undefined): PdfResult | null {
  if (!key) return null;
  const hit = pdfCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    pdfCache.delete(key);
    return null;
  }
  return hit.result;
}

function remember(key: string | undefined, result: PdfResult) {
  if (!key) return;
  pdfCache.delete(key);
  pdfCache.set(key, { result, at: Date.now() });
  while (pdfCache.size > CACHE_MAX_ENTRIES) {
    const oldest = pdfCache.keys().next().value;
    if (oldest === undefined) break;
    pdfCache.delete(oldest);
  }
}

/**
 * A cache key for a document: the owner, then a hash of every input the print
 * page reads. Pass the same values the page renders from — the stored JSON, the
 * template settings, the photo — so any change to any of them misses.
 */
export function pdfCacheKey(userId: string, kind: string, inputs: unknown): string {
  const digest = createHash("sha256").update(JSON.stringify(inputs ?? null)).digest("hex");
  return `${userId}:${kind}:${digest}`;
}

/**
 * Everything /print/[id] reads, so an edit to any of it renders afresh. The
 * same shape export_resume_pdf passes, which is what lets a download right
 * after the tool's render come straight out of the cache.
 */
export function resumePdfKey(
  userId: string,
  resume: {
    id: string;
    updatedAt: Date;
    data: unknown;
    template: string;
    accent: string;
    fontFamily: string;
    fontSize: number;
    lineHeight: number;
    pageMargin: number;
    photo: string | null;
  },
) {
  return pdfCacheKey(userId, `resume:${resume.id}`, [
    resume.updatedAt.toISOString(),
    resume.data,
    resume.template,
    resume.accent,
    resume.fontFamily,
    resume.fontSize,
    resume.lineHeight,
    resume.pageMargin,
    resume.photo,
  ]);
}

/**
 * Everything /print/letter/[id] reads: the letter, the profile its letterhead
 * is drawn from, and the account name it falls back to.
 */
export function letterPdfKey(
  userId: string,
  letter: { id: string },
  profile: object,
  accountName: string,
) {
  return pdfCacheKey(userId, `letter:${letter.id}`, [letter, profile, accountName]);
}

/**
 * Render a URL of this app to PDF, authenticated as the given session token.
 *
 * The token is a short-lived row in the ordinary Session table rather than a
 * new kind of credential: the print page keeps its `requireUser()` guard, and
 * nothing new is exempt from authentication.
 */
export async function renderPdf(input: {
  url: string;
  sessionCookie: { name: string; value: string; domain: string; secure: boolean };
  /**
   * The element that proves the page rendered a document rather than a redirect
   * to the login screen. A selector rather than a fixed class because letters
   * print through this same function and are not resumes; the default keeps
   * every existing caller reading exactly as it did.
   */
  marker?: string;
  /** From pdfCacheKey. Omit and every call renders. */
  cacheKey?: string;
}): Promise<PdfResult> {
  const hit = cached(input.cacheKey);
  if (hit) return hit;

  const executablePath = chromiumPath();
  if (!executablePath) {
    throw new Error(
      "No Chromium on this host, so the server cannot render a PDF. Use the print page instead.",
    );
  }

  inFlight += 1;
  let context: BrowserContext | null = null;
  try {
    const browser = await warmBrowser(executablePath);
    context = await browser.newContext();
    await context.addCookies([
      {
        name: input.sessionCookie.name,
        value: input.sessionCookie.value,
        domain: input.sessionCookie.domain,
        path: "/",
        httpOnly: true,
        secure: input.sessionCookie.secure,
        sameSite: "Lax",
      },
    ]);

    const page = await context.newPage();
    const response = await page.goto(input.url, { waitUntil: "networkidle", timeout: 30_000 });
    if (!response || !response.ok()) {
      throw new Error(`The print page answered ${response?.status() ?? "nothing"}.`);
    }

    // The page must have actually rendered a document, not a redirect to login.
    const paper = await page.locator(input.marker ?? ".resume-paper").count();
    if (paper === 0) throw new Error("The print page rendered no document.");

    const bytes = await page.pdf({
      format: "Letter",
      printBackground: true,
      // No margin stated here: the document's own @page rule (zero) and its
      // cloned padding carry it, and preferCSSPageSize is what makes Chromium
      // honour that rather than its own default. Setting one here as well is a second place for the margin
      // to be decided, which is how the PDF and the print page drift apart.
      preferCSSPageSize: true,
    });

    const result = { bytes, pages: countPages(bytes) };
    remember(input.cacheKey, result);
    return result;
  } finally {
    // The context, never the browser: closing it drops this render's cookies
    // and pages and leaves the process warm for the next one.
    await context?.close().catch(() => {});
    releaseBrowser();
  }
}

/** Count `/Type /Page` objects. Crude, but read off the real file. */
function countPages(bytes: Buffer) {
  const matches = bytes.toString("latin1").match(/\/Type\s*\/Page[^s]/g);
  return Math.max(1, matches?.length ?? 1);
}

/**
 * Why the server will not render a PDF for this person, or null when it will.
 * Two reasons and one fallback: no browser on the host, or a paid feature on
 * the free plan. Either way the print page makes the same document in their
 * own browser, which is what every caller offers instead.
 */
export async function serverPdfBlocked(userId: string): Promise<string | null> {
  if (!pdfRenderingAvailable()) {
    return "This instance has no headless browser, so it cannot render PDFs server-side. Open the print url and use the browser's Save as PDF.";
  }
  if (!(await planAllows(userId, "serverPdf"))) return FEATURE_REFUSAL.serverPdf;
  return null;
}
