import { createHash } from "node:crypto";
import { db } from "@/lib/db";
import { assertPublicTarget } from "@/lib/safe-fetch";

/**
 * Search by meaning, on the person's own embeddings key.
 *
 * search_me is Postgres full-text search, and it is good at what it does:
 * stems, prefixes, ranking. What it cannot do is know that "grew revenue"
 * and "doubled ARR" are the same claim, or that "led a migration" answers a
 * posting that asks for "large-scale change management". That is the gap this
 * fills, and only for people who turn it on.
 *
 * Three decisions worth knowing:
 *
 * - **The person's key, any OpenAI-compatible endpoint.** Anthropic has no
 *   embeddings API, and the instance pays for nothing here. One shape —
 *   POST {base}/embeddings, { model, input } — covers OpenAI, Voyage, Mistral,
 *   Together and a local Ollama, so a provider is a URL rather than code.
 * - **No pgvector.** The extension is not on every managed Postgres, and
 *   needing it would break "DATABASE_URL is the only thing you set". One
 *   person's Me is a few hundred passages; reading their vectors and taking
 *   cosines in Node costs a few milliseconds. If that ever stops being true,
 *   the table is the place to add a vector column, not the callers.
 * - **Indexed lazily, by hash.** Every search first brings the index up to
 *   date: passages whose text changed are embedded again, passages whose
 *   record is gone are deleted, and nothing else is touched. Capped per call
 *   so one search after a big import cannot hang; the rest follows on the
 *   next. Turning it on indexes everything once, up front.
 *
 * The key is a credential, like AssistantKey: set from Settings, never
 * exported, never returned whole, never readable by a tool.
 */

export const DEFAULT_BASE_URL = "https://api.openai.com/v1";
export const DEFAULT_MODEL = "text-embedding-3-small";

/** Passages a single search may embed before answering. */
const SEARCH_INDEX_CAP = 128;
/** What turning it on (or "index now") may embed in one go. */
const FULL_INDEX_CAP = 2_000;
const BATCH = 64;
const CHUNK_CHARS = 900;
const TIMEOUT_MS = 30_000;

export type SemanticView = {
  set: boolean;
  baseUrl: string;
  model: string;
  /** The key's last four characters, or "" when none is stored. */
  hint: string;
  passages: number;
  pending: number;
  indexedAt: Date | null;
  lastError: string;
};

export type SemanticMatch = {
  kind: "profile" | "role" | "highlight" | "note" | "project";
  id: string;
  title: string;
  subtitle: string;
  excerpt: string;
  similarity: number;
};

type Config = { baseUrl: string; apiKey: string; model: string; dimensions: number };

export async function getSemanticSearch(userId: string): Promise<SemanticView> {
  const row = await db.semanticSearch.findUnique({ where: { userId } });
  if (!row) {
    return { set: false, baseUrl: DEFAULT_BASE_URL, model: DEFAULT_MODEL, hint: "", passages: 0, pending: 0, indexedAt: null, lastError: "" };
  }
  const [passages, wanted] = await Promise.all([db.meChunk.count({ where: { userId } }), desiredChunks(userId, row.model)]);
  const have = new Set(
    (await db.meChunk.findMany({ where: { userId }, select: { hash: true } })).map((chunk) => chunk.hash),
  );
  return {
    set: true,
    baseUrl: row.baseUrl,
    model: row.model,
    hint: row.apiKey ? row.apiKey.slice(-4) : "",
    passages,
    pending: wanted.filter((chunk) => !have.has(chunk.hash)).length,
    indexedAt: row.indexedAt,
    lastError: row.lastError,
  };
}

/**
 * Turn it on, or change the endpoint, key or model. Checked with one real call
 * before anything is saved, because a wrong URL here otherwise fails silently
 * on every search. Then indexes everything, up to FULL_INDEX_CAP passages.
 *
 * An empty apiKey keeps the stored one when a row exists — the settings form
 * never shows it back, so "change the model" must not mean "type the key
 * again". The address must be public https for members; an admin may point
 * at a private or plain-http address (their own Ollama), since the machine
 * the request comes from is theirs.
 */
export async function setSemanticSearch(
  userId: string,
  input: { baseUrl?: string; apiKey?: string; model?: string },
): Promise<SemanticView> {
  const existing = await db.semanticSearch.findUnique({ where: { userId } });
  const baseUrl = (input.baseUrl ?? existing?.baseUrl ?? DEFAULT_BASE_URL).trim().replace(/\/+$/, "") || DEFAULT_BASE_URL;
  const model = (input.model ?? existing?.model ?? DEFAULT_MODEL).trim().slice(0, 120) || DEFAULT_MODEL;
  const apiKey = (input.apiKey ?? "").trim() || existing?.apiKey || "";
  if (apiKey.length > 500) throw new Error("That key is longer than any provider issues.");

  await checkAddress(userId, baseUrl);
  const [probe] = await embed({ baseUrl, apiKey, model, dimensions: 0 }, ["Hired: checking this embeddings endpoint."]);
  const dimensions = probe.length;

  // A different model or size means every stored vector is in another space.
  if (existing && (existing.model !== model || existing.dimensions !== dimensions || existing.baseUrl !== baseUrl)) {
    await db.meChunk.deleteMany({ where: { userId } });
  }
  await db.semanticSearch.upsert({
    where: { userId },
    create: { userId, baseUrl, apiKey, model, dimensions, lastError: "" },
    update: { baseUrl, apiKey, model, dimensions, lastError: "" },
  });
  await syncIndex(userId, FULL_INDEX_CAP).catch(() => undefined);
  return getSemanticSearch(userId);
}

/** Off: the settings row and every passage go. search_me is words-only again. */
export async function clearSemanticSearch(userId: string): Promise<SemanticView> {
  await db.$transaction([
    db.meChunk.deleteMany({ where: { userId } }),
    db.semanticSearch.deleteMany({ where: { userId } }),
  ]);
  return getSemanticSearch(userId);
}

/** "Index now" on the settings card: everything outstanding, up to the cap. */
export async function reindexSemanticSearch(userId: string) {
  const result = await syncIndex(userId, FULL_INDEX_CAP);
  return { ...result, view: await getSemanticSearch(userId) };
}

/**
 * The passages that most resemble `query`, best first, one per record.
 *
 * null when search by meaning is off — the caller's cue to stay words-only.
 * An empty list when it is on but the provider failed: search_me still
 * answers from full-text, and the failure is kept for the settings card
 * rather than thrown at an assistant that cannot fix a key.
 */
export async function semanticMatches(userId: string, query: string, limit: number): Promise<SemanticMatch[] | null> {
  const config = await db.semanticSearch.findUnique({ where: { userId } });
  if (!config) return null;
  try {
    await syncIndex(userId, SEARCH_INDEX_CAP);
    const [vector] = await embed(config, [query]);
    const chunks = await db.meChunk.findMany({
      where: { userId },
      select: { kind: true, recordId: true, title: true, subtitle: true, text: true, vector: true },
    });
    const best = new Map<string, SemanticMatch>();
    for (const chunk of chunks) {
      const similarity = cosine(vector, fromBytes(chunk.vector));
      const key = `${chunk.kind}:${chunk.recordId}`;
      const seen = best.get(key);
      if (seen && seen.similarity >= similarity) continue;
      best.set(key, {
        kind: chunk.kind as SemanticMatch["kind"],
        id: chunk.recordId,
        title: chunk.title,
        subtitle: chunk.subtitle,
        excerpt: chunk.text.length > 320 ? `${chunk.text.slice(0, 317).trimEnd()}…` : chunk.text,
        similarity,
      });
    }
    return [...best.values()].sort((a, b) => b.similarity - a.similarity).slice(0, Math.max(1, limit));
  } catch (error) {
    await recordError(userId, error);
    return [];
  }
}

// ---------------------------------------------------------------------------
// The index
// ---------------------------------------------------------------------------

type Desired = { kind: SemanticMatch["kind"]; recordId: string; chunk: number; hash: string; title: string; subtitle: string; text: string; input: string };

/**
 * Bring the stored passages in line with the records: delete what is gone or
 * changed, embed what is new, at most `cap` of them. Returns what it did and
 * how many are still outstanding.
 */
async function syncIndex(userId: string, cap: number) {
  const config = await db.semanticSearch.findUnique({ where: { userId } });
  if (!config) return { embedded: 0, removed: 0, remaining: 0 };
  const wanted = await desiredChunks(userId, config.model);
  const stored = await db.meChunk.findMany({
    where: { userId },
    select: { id: true, kind: true, recordId: true, chunk: true, hash: true },
  });
  const wantedBySlot = new Map(wanted.map((chunk) => [`${chunk.kind}:${chunk.recordId}:${chunk.chunk}`, chunk]));
  const stale = stored.filter((chunk) => wantedBySlot.get(`${chunk.kind}:${chunk.recordId}:${chunk.chunk}`)?.hash !== chunk.hash);
  if (stale.length > 0) await db.meChunk.deleteMany({ where: { userId, id: { in: stale.map((chunk) => chunk.id) } } });

  const fresh = new Set(stored.filter((chunk) => !stale.includes(chunk)).map((chunk) => chunk.hash));
  const missing = wanted.filter((chunk) => !fresh.has(chunk.hash));
  const now = missing.slice(0, cap);
  let embedded = 0;
  try {
    for (let start = 0; start < now.length; start += BATCH) {
      const batch = now.slice(start, start + BATCH);
      const vectors = await embed(config, batch.map((chunk) => chunk.input));
      await db.meChunk.createMany({
        data: batch.map((chunk, index) => ({
          userId,
          kind: chunk.kind,
          recordId: chunk.recordId,
          chunk: chunk.chunk,
          hash: chunk.hash,
          title: chunk.title.slice(0, 300),
          subtitle: chunk.subtitle.slice(0, 300),
          text: chunk.text,
          vector: toBytes(vectors[index]),
        })),
        skipDuplicates: true,
      });
      embedded += batch.length;
    }
  } catch (error) {
    await recordError(userId, error);
    throw error;
  }
  if (embedded > 0 || stale.length > 0 || config.lastError) {
    await db.semanticSearch.update({ where: { userId }, data: { indexedAt: new Date(), lastError: "" } });
  }
  return { embedded, removed: stale.length, remaining: missing.length - embedded };
}

/**
 * Every passage search_me could return, in the same five kinds and with the
 * same exclusions: archived highlights stay out, the profile's private
 * background stays out (get_me_snapshot hands that over whole).
 */
async function desiredChunks(userId: string, model: string): Promise<Desired[]> {
  const [profile, roles, highlights, notes, projects] = await Promise.all([
    db.profile.findUnique({ where: { userId }, select: { id: true, fullName: true, headline: true, summary: true } }),
    db.role.findMany({
      where: { userId },
      select: { id: true, title: true, company: true, startDate: true, endDate: true, isCurrent: true, summary: true, background: true },
    }),
    db.highlight.findMany({
      where: { userId, archived: false },
      select: { id: true, text: true, impact: true, role: { select: { title: true, company: true } } },
    }),
    db.note.findMany({ where: { userId }, select: { id: true, title: true, body: true, tags: true } }),
    db.project.findMany({ where: { userId }, select: { id: true, name: true, role: true, description: true, background: true } }),
  ]);

  const out: Desired[] = [];
  const add = (kind: Desired["kind"], recordId: string, title: string, subtitle: string, body: string) => {
    chunkText(body).forEach((text, chunk) => {
      const input = `${title}${subtitle ? ` (${subtitle})` : ""}\n${text}`;
      const hash = createHash("sha256").update(`${model}\n${input}`).digest("hex").slice(0, 32);
      out.push({ kind, recordId, chunk, hash, title, subtitle, text, input });
    });
  };

  if (profile && (profile.headline || profile.summary)) {
    add("profile", profile.id, profile.fullName || "Profile", profile.headline, [profile.headline, profile.summary].filter(Boolean).join("\n\n"));
  }
  for (const role of roles) {
    const dates = `${role.startDate}${role.isCurrent ? " – Present" : role.endDate ? ` – ${role.endDate}` : ""}`;
    add("role", role.id, `${role.title} @ ${role.company}`, dates, [role.summary, role.background].filter(Boolean).join("\n\n"));
  }
  for (const highlight of highlights) {
    const where = highlight.role ? `${highlight.role.title} @ ${highlight.role.company}` : "Unassigned";
    add("highlight", highlight.id, highlight.text, where, [highlight.text, highlight.impact].filter(Boolean).join("\n\n"));
  }
  for (const note of notes) add("note", note.id, note.title, note.tags.join(", "), note.body);
  for (const project of projects) {
    add("project", project.id, project.name, project.role, [project.description, project.background].filter(Boolean).join("\n\n"));
  }
  return out;
}

/**
 * Paragraphs packed up to CHUNK_CHARS, a long paragraph cut at sentence ends.
 * Small enough that a passage is about one thing, which is what makes its
 * vector mean something; large enough that a role is a handful, not fifty.
 */
export function chunkText(body: string): string[] {
  const paragraphs = body
    .split(/\n\s*\n/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .flatMap((paragraph) => {
      if (paragraph.length <= CHUNK_CHARS) return [paragraph];
      const pieces: string[] = [];
      let current = "";
      for (const sentence of paragraph.split(/(?<=[.!?])\s+/)) {
        if (current && current.length + sentence.length + 1 > CHUNK_CHARS) {
          pieces.push(current);
          current = "";
        }
        current = current ? `${current} ${sentence}` : sentence;
        while (current.length > CHUNK_CHARS) {
          pieces.push(current.slice(0, CHUNK_CHARS));
          current = current.slice(CHUNK_CHARS);
        }
      }
      if (current) pieces.push(current);
      return pieces;
    });
  const chunks: string[] = [];
  let current = "";
  for (const paragraph of paragraphs) {
    if (current && current.length + paragraph.length + 2 > CHUNK_CHARS) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current}\n\n${paragraph}` : paragraph;
  }
  if (current) chunks.push(current);
  return chunks;
}

// ---------------------------------------------------------------------------
// The provider
// ---------------------------------------------------------------------------

async function checkAddress(userId: string, baseUrl: string) {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    throw new Error("That address is not a URL. It looks like https://api.openai.com/v1.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("The address has to start https://.");
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role === "ADMIN") return;
  await assertPublicTarget(baseUrl, { httpsOnly: true });
}

/** POST {base}/embeddings. Throws with the provider's own message on failure. */
async function embed(config: Config, inputs: string[]): Promise<number[][]> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;
  let response: Response;
  try {
    response = await fetch(`${config.baseUrl}/embeddings`, {
      method: "POST",
      headers,
      body: JSON.stringify({ model: config.model, input: inputs }),
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`Could not reach ${config.baseUrl}: ${error instanceof Error ? error.message : "no answer"}.`);
  }
  const body = (await response.json().catch(() => null)) as {
    data?: { embedding?: number[]; index?: number }[];
    error?: { message?: string } | string;
    detail?: string;
  } | null;
  if (!response.ok) {
    const said = typeof body?.error === "string" ? body.error : body?.error?.message ?? body?.detail ?? "";
    throw new Error(`The embeddings endpoint answered ${response.status}${said ? `: ${said.slice(0, 300)}` : "."}`);
  }
  const data = body?.data;
  if (!Array.isArray(data) || data.length !== inputs.length || data.some((row) => !Array.isArray(row.embedding))) {
    throw new Error("The endpoint answered, but not with embeddings. Check the address ends at /v1 and the model is an embeddings model.");
  }
  const vectors = [...data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0)).map((row) => row.embedding as number[]);
  if (config.dimensions && vectors.some((vector) => vector.length !== config.dimensions)) {
    throw new Error(`The model now answers with ${vectors[0].length} dimensions instead of ${config.dimensions}. Save the settings again to rebuild the index.`);
  }
  return vectors;
}

async function recordError(userId: string, error: unknown) {
  const message = error instanceof Error ? error.message : "Search by meaning failed.";
  await db.semanticSearch.updateMany({ where: { userId }, data: { lastError: message.slice(0, 500) } }).catch(() => {});
}

function toBytes(vector: number[]): Uint8Array<ArrayBuffer> {
  return new Uint8Array(Float32Array.from(vector).buffer);
}

function fromBytes(bytes: Uint8Array): Float32Array {
  // Copied, because a Buffer from the driver can sit at an offset that is not
  // a multiple of four inside a shared pool.
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return new Float32Array(copy.buffer);
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  if (a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na === 0 || nb === 0 ? 0 : dot / Math.sqrt(na * nb);
}
