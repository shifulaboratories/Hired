/**
 * MCP resources: Me and each resume, as documents a client can attach.
 *
 * A resource is what a person picks from a client's attach menu ("add Me to
 * this chat"), where a tool is what the model decides to call. Same data, a
 * different door, so this file holds no reads of its own: every read is a tool
 * call through dispatchTool, which is where the scope check, the timing and
 * the data layer already live. A connection that is not served get_resume is
 * not served the resume resources either.
 *
 * Stateless like the rest of the transport: nothing is subscribed to and the
 * list is rebuilt per request.
 */
import { dispatchTool } from "@/lib/mcp/dispatch";
import { outOfScope, type McpContext } from "@/lib/mcp/tools";
import { listResumes } from "@/lib/data/resumes";
import { WIDGET_RESOURCE } from "@/lib/mcp/structured";

const ME_URI = "hired://me";
const RESUME_PREFIX = "hired://resumes/";

export const RESOURCE_TEMPLATES = [
  {
    uriTemplate: `${RESUME_PREFIX}{id}`,
    name: "resume",
    title: "A resume",
    description: "One resume document as JSON, the same as get_resume returns.",
    mimeType: "application/json",
  },
];

const served = (name: string, ctx: McpContext) => !outOfScope(name, ctx.user, ctx.scope);

/** The pipeline widget is listed wherever a tool that draws it is served. */
export const widgetServed = (ctx: McpContext) => served("list_applications", ctx) || served("get_application", ctx);

export async function listResources(ctx: McpContext) {
  const out: { uri: string; name: string; title: string; description: string; mimeType: string }[] = [];
  if (widgetServed(ctx)) out.push(WIDGET_RESOURCE);
  if (served("get_me_snapshot", ctx)) {
    out.push({
      uri: ME_URI,
      name: "me",
      title: "Me",
      description:
        "Everything in Me: profile, every role with its background, highlights, education, projects, skills and notes. Read its writingRules and notSettled before writing from it.",
      mimeType: "application/json",
    });
  }
  if (served("get_resume", ctx)) {
    for (const resume of await listResumes(ctx.userId)) {
      out.push({
        uri: `${RESUME_PREFIX}${resume.id}`,
        name: `resume-${resume.id}`,
        title: resume.name,
        description: [resume.targetRole, resume.targetCompany].filter(Boolean).join(" at ") || "Resume",
        mimeType: "application/json",
      });
    }
  }
  return out;
}

export async function readResource(
  uri: string,
  ctx: McpContext,
): Promise<{ ok: true; data: unknown } | { ok: false; notFound: boolean; message: string }> {
  let call: { name: string; args: Record<string, unknown> } | null = null;
  if (uri === ME_URI) call = { name: "get_me_snapshot", args: {} };
  else if (uri.startsWith(RESUME_PREFIX) && uri.length > RESUME_PREFIX.length) {
    call = { name: "get_resume", args: { id: uri.slice(RESUME_PREFIX.length) } };
  }
  if (!call) return { ok: false, notFound: true, message: `No resource at ${uri}` };
  try {
    const result = await dispatchTool(call.name, call.args, ctx);
    if (!result.ok) return { ok: false, notFound: false, message: result.message };
    return { ok: true, data: result.result };
  } catch (error) {
    // get_resume throws for an id that is not this person's, which to a
    // resource reader is simply "not here".
    return { ok: false, notFound: true, message: error instanceof Error ? error.message : String(error) };
  }
}
