/**
 * completion/complete for workflow arguments, and turning what it offered back
 * into ids when the workflow is fetched.
 *
 * Skipped in December 2026 because every argument worth completing is an id and
 * a menu of cuids helps nobody. The fix is a readable label on the way out and
 * a lookup on the way back in (src/lib/data/completions.ts), so a person picks
 * "Acme · Staff Engineer" and the workflow still receives the application id.
 *
 * Stateless like the rest of the transport: each request reads what it needs
 * and nothing about what was offered is remembered between the two calls.
 */
import { completeLabels, resolveLabel, type CompletionKind } from "@/lib/data/completions";
import { LETTER_KINDS } from "@/lib/data/letters";
import { promptsFor, type McpContext } from "@/lib/mcp/tools";

/** Arguments that point at a record, by name, whichever workflow carries them. */
const RECORD_ARGUMENTS: Record<string, CompletionKind> = {
  application_id: "application",
  contact_id: "contact",
  role_id: "role",
  company: "company",
};

/** Arguments with a fixed set of answers, per workflow. */
const FIXED_ARGUMENTS: Record<string, Record<string, readonly string[]>> = {
  write_letter: { kind: LETTER_KINDS },
  review_packet: { kind: ["self-review", "promotion", "brag doc"] },
  onboard_teammate: { role: ["MEMBER", "ADMIN"] },
};

type Completion = { values: string[]; total: number; hasMore: boolean };

const EMPTY: Completion = { values: [], total: 0, hasMore: false };

function served(name: string, ctx: McpContext) {
  return promptsFor(ctx.user, ctx.scope).find((prompt) => prompt.name === name) ?? null;
}

/**
 * The answer to one completion/complete request. Anything this server does not
 * complete — a resource template, an unknown workflow, a free-text argument —
 * gets an empty list rather than an error, which is what the spec asks for.
 */
export async function complete(params: Record<string, unknown>, ctx: McpContext): Promise<Completion> {
  const ref = (params.ref ?? {}) as { type?: string; name?: string };
  const argument = (params.argument ?? {}) as { name?: string; value?: string };
  if (ref.type !== "ref/prompt" || typeof ref.name !== "string" || typeof argument.name !== "string") return EMPTY;
  const prompt = served(ref.name, ctx);
  if (!prompt || !prompt.arguments.some((arg) => arg.name === argument.name)) return EMPTY;
  const typed = typeof argument.value === "string" ? argument.value : "";

  const fixed = FIXED_ARGUMENTS[prompt.name]?.[argument.name];
  if (fixed) {
    const values = fixed.filter((value) => value.toLowerCase().startsWith(typed.toLowerCase()));
    return { values: [...values], total: values.length, hasMore: false };
  }
  const kind = RECORD_ARGUMENTS[argument.name];
  if (!kind) return EMPTY;
  const values = await completeLabels(ctx.userId, kind, typed);
  // completeLabels caps its read, so a full page may not be everything.
  return { values, total: values.length, hasMore: values.length >= 50 };
}

/**
 * A workflow's arguments with any label turned back into its id. An argument
 * that does not resolve is left as typed: the workflow text still reaches the
 * assistant, which can look the thing up by name.
 */
export async function resolvePromptArguments(
  args: Record<string, string>,
  ctx: McpContext,
): Promise<Record<string, string>> {
  const out = { ...args };
  for (const [name, value] of Object.entries(args)) {
    const kind = RECORD_ARGUMENTS[name];
    if (!kind || kind === "company" || typeof value !== "string") continue;
    const id = await resolveLabel(ctx.userId, kind, value);
    if (id) out[name] = id;
  }
  return out;
}
