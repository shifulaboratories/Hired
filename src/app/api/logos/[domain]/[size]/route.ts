import { currentUserForApi } from "@/lib/auth";
import { logoSourceUrl } from "@/lib/company";
import { getSettings } from "@/lib/settings";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Company logos, fetched once per instance and served from this origin.
 *
 * The board used to have every browser fetch every logo from twenty-icons.com
 * itself: a fresh DNS lookup and TLS handshake to a third party before the
 * first logo could paint, repeated on every new device, and the third party
 * learned which companies were in which person's pipeline from their IP. Now
 * the browser asks this instance over the connection it already has open, and
 * this instance asks the icon service once and keeps the answer.
 *
 * The cache is process memory — small images, a bounded count, gone on
 * restart, rebuilt on demand. Nothing about a person is kept: the key is a
 * domain and a size, and the same Acme logo serves everyone who tracks Acme.
 * The browser keeps its copy for a month, so this route is mostly a first-visit
 * cost.
 *
 * Signed-in only, so it is not an open proxy. The shared pipeline page, which
 * has no session, keeps asking the icon service directly.
 */
const MAX_ENTRIES = 500;
const MISS_TTL_MS = 6 * 60 * 60_000;
type Entry = { body: Uint8Array | null; type: string; at: number };
const logos = new Map<string, Entry>();

/** A bare hostname, as companyDomain produces it. Anything else is refused. */
const DOMAIN = /^(?=.{3,253}$)[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ domain: string; size: string }> },
) {
  const user = await currentUserForApi();
  if (!user) return new Response("Sign in first.", { status: 401 });
  const { companyLogos } = await getSettings();
  if (!companyLogos) return new Response("Logos are off on this instance.", { status: 404 });

  const { domain: raw, size: rawSize } = await params;
  const domain = decodeURIComponent(raw).toLowerCase();
  const size = Number(rawSize);
  if (!DOMAIN.test(domain) || !Number.isInteger(size) || size < 1 || size > 512) {
    return new Response("Not a domain.", { status: 400 });
  }

  const source = logoSourceUrl(domain, size);
  const key = source;
  let entry = logos.get(key);
  if (entry && entry.body === null && Date.now() - entry.at > MISS_TTL_MS) entry = undefined;
  if (!entry) {
    entry = await fetchLogo(source);
    logos.delete(key);
    logos.set(key, entry);
    while (logos.size > MAX_ENTRIES) {
      const oldest = logos.keys().next().value;
      if (oldest === undefined) break;
      logos.delete(oldest);
    }
  }

  if (!entry.body) {
    // The avatar treats an error as "no logo" and keeps the monogram. Cached
    // for a day by the browser so a company with no favicon is not re-asked on
    // every board load.
    return new Response(null, { status: 404, headers: { "Cache-Control": "private, max-age=86400" } });
  }
  return new Response(entry.body as BodyInit, {
    headers: {
      "Content-Type": entry.type,
      "Cache-Control": "private, max-age=2592000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function fetchLogo(source: string): Promise<Entry> {
  try {
    const response = await fetch(source, {
      signal: AbortSignal.timeout(5_000),
      redirect: "follow",
      headers: { Accept: "image/*" },
    });
    const type = response.headers.get("content-type") ?? "";
    if (!response.ok || !type.startsWith("image/")) return { body: null, type: "", at: Date.now() };
    const body = new Uint8Array(await response.arrayBuffer());
    // Over 256 kB is not a favicon, and a 1px image is a miss dressed as a hit
    // (the avatar checks naturalWidth for the same reason).
    if (body.byteLength === 0 || body.byteLength > 256 * 1024) {
      return { body: null, type: "", at: Date.now() };
    }
    return { body, type, at: Date.now() };
  } catch {
    // A timeout is not remembered as a miss for long: it says nothing about
    // the company, only about the network just now.
    return { body: null, type: "", at: Date.now() - MISS_TTL_MS + 5 * 60_000 };
  }
}
