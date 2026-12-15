import { userByMcpToken } from "@/lib/auth";
import { dispatchTool } from "@/lib/mcp/dispatch";
import { splitLinks, splitNotice, tools, toolsFor, type McpContext, type McpTool } from "@/lib/mcp/tools";
import { recordSystemEvent } from "@/lib/data/system";
import { baseUrlFrom } from "@/lib/request-url";
import { getSettings } from "@/lib/settings";
import { recordUsage } from "@/lib/data/usage";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * The REST API: the same tools an assistant calls over MCP, as plain HTTP.
 *
 * Not a second implementation. Every request here goes through dispatchTool,
 * the one door MCP and the built-in assistant already use, so the admin check,
 * the connection's scope and the change log apply identically, and a tool
 * added next year is an endpoint without anybody writing one. Invariant 2.
 *
 * Authentication is a connection token — the rsm_ value in a connection URL —
 * as `Authorization: Bearer <token>`. One credential kind for every program
 * that acts as you, revoked or rotated from the same list in Settings. Each
 * request re-resolves its user, like the MCP transport: nothing is held.
 *
 *   GET  /api/v1                     who you are and what is here
 *   GET  /api/v1/tools               every tool this token is served, with schemas
 *   POST /api/v1/tools/<name>        run one; the JSON body is its arguments
 *   GET  /api/v1/tools/<name>?a=b    run a read-only one; arguments from the query
 *   GET  /api/v1/applications[/id]   and companies, contacts, resumes, tasks,
 *                                     roles, interviews, offers: shorthands for
 *                                     the list_ and get_ tools
 *
 * Answers are JSON: `{ data, notice?, next? }` on success, `{ error }` with a
 * 4xx otherwise. A tool that throws is a 422 — the request was understood and
 * the data said no — and the message is the same sentence MCP would show.
 */

const RESOURCES: Record<string, { list: string; get?: string; idArg?: string }> = {
  applications: { list: "list_applications", get: "get_application" },
  companies: { list: "list_companies", get: "get_company" },
  contacts: { list: "list_contacts", get: "get_contact" },
  resumes: { list: "list_resumes", get: "get_resume" },
  tasks: { list: "list_tasks" },
  roles: { list: "list_roles", get: "get_role" },
  interviews: { list: "list_interviews", get: "get_interview" },
  offers: { list: "list_offers" },
  letters: { list: "list_letters", get: "get_letter" },
  tags: { list: "list_tags" },
};

const TOOL_NAMES = new Set(tools.map((tool) => tool.name));

/**
 * Any origin may call it: the credential is a bearer token a browser never
 * sends on its own, so CORS protects nothing here and refusing it only stops
 * somebody's own dashboard page from reading their own data.
 */
const HEADERS = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body, null, 2), { status, headers: HEADERS });
}

function bearer(request: Request) {
  const match = /^Bearer\s+(.+)$/i.exec((request.headers.get("authorization") ?? "").trim());
  return match?.[1]?.trim() ?? null;
}

/**
 * Query-string values arrive as strings; the tool's own schema says what each
 * one should be. Numbers and booleans are converted, arrays split on commas,
 * and anything the schema does not know is passed through for the tool to
 * refuse in its own words.
 */
function argsFromQuery(tool: McpTool, params: URLSearchParams): Record<string, unknown> {
  const properties = ((tool.inputSchema as { properties?: Record<string, { type?: string | string[] }> }).properties ??
    {}) as Record<string, { type?: string | string[] }>;
  const args: Record<string, unknown> = {};
  for (const [key, raw] of params) {
    const type = properties[key]?.type;
    const kinds = Array.isArray(type) ? type : [type];
    if (kinds.includes("array")) args[key] = raw.split(",").map((part) => part.trim()).filter(Boolean);
    else if (kinds.includes("integer") || kinds.includes("number")) args[key] = Number(raw);
    else if (kinds.includes("boolean")) args[key] = raw === "true" || raw === "1";
    else args[key] = raw;
  }
  return args;
}

async function handle(request: Request, path: string[]): Promise<Response> {
  const caller = await userByMcpToken(bearer(request), request.headers.get("user-agent") ?? "");
  if (!caller) {
    return json(
      { error: "Send a connection token as Authorization: Bearer rsm_…. Make one in Settings → Connections." },
      401,
    );
  }
  recordUsage(caller.user.id, "api");
  const settings = await getSettings();
  const ctx: McpContext = {
    userId: caller.user.id,
    user: caller.user,
    connectionId: caller.connectionId,
    connectionName: caller.connectionName,
    scope: caller.scope,
    baseUrl: settings.publicUrl || baseUrlFrom(request.headers, request.url),
  };
  const served = toolsFor(caller.user, caller.scope).filter((tool) => TOOL_NAMES.has(tool.name));
  const url = new URL(request.url);
  const method = request.method;

  if (path.length === 0) {
    return json({
      data: {
        you: { email: caller.user.email, name: caller.user.name },
        connection: { name: caller.connectionName, scope: caller.scope },
        tools: served.length,
        endpoints: {
          tools: "/api/v1/tools",
          run: "POST /api/v1/tools/<name> with the arguments as a JSON body",
          resources: Object.keys(RESOURCES).map((name) => `/api/v1/${name}`),
        },
        manual: "https://docs.hired.tools/guides/rest-api",
      },
    });
  }

  let toolName: string;
  let args: Record<string, unknown>;

  if (path[0] === "tools") {
    if (path.length === 1) {
      if (method !== "GET") return json({ error: "GET /api/v1/tools lists them." }, 405);
      return json({
        data: served.map((tool) => ({
          name: tool.name,
          title: tool.title,
          description: tool.description,
          readOnly: tool.annotations.readOnlyHint === true,
          inputSchema: tool.inputSchema,
        })),
      });
    }
    toolName = path[1];
    const tool = served.find((candidate) => candidate.name === toolName);
    if (!tool) return json({ error: `No tool called ${toolName} on this connection. GET /api/v1/tools lists them.` }, 404);
    if (method === "GET") {
      // Reads only: a GET that changes things is a link-preview bot away from
      // archiving somebody's pipeline.
      if (tool.annotations.readOnlyHint !== true) {
        return json({ error: `${toolName} changes things, so it takes POST with a JSON body.` }, 405);
      }
      args = argsFromQuery(tool, url.searchParams);
    } else {
      const text = await request.text();
      try {
        args = text.trim() ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        return json({ error: "The body is not JSON." }, 400);
      }
      if (!args || typeof args !== "object" || Array.isArray(args)) {
        return json({ error: "The body is a JSON object of the tool's arguments." }, 400);
      }
    }
  } else {
    const resource = RESOURCES[path[0]];
    if (!resource || path.length > 2) return json({ error: `Nothing at /api/v1/${path.join("/")}.` }, 404);
    if (method !== "GET") return json({ error: "The resource shorthands are read-only. POST to /api/v1/tools/<name> to change things." }, 405);
    if (path.length === 2) {
      if (!resource.get) return json({ error: `There is no single-item read for ${path[0]}.` }, 404);
      toolName = resource.get;
      args = { id: decodeURIComponent(path[1]) };
    } else {
      toolName = resource.list;
      const tool = served.find((candidate) => candidate.name === toolName);
      if (!tool) return json({ error: `${toolName} is not served on this connection.` }, 403);
      args = argsFromQuery(tool, url.searchParams);
    }
  }

  try {
    const dispatched = await dispatchTool(toolName, args, ctx);
    if (!dispatched.ok) return json({ error: dispatched.message }, 403);
    const { data: noticed, notice } = splitNotice(dispatched.result);
    const { data, links } = splitLinks(noticed);
    return json({
      data: data ?? { ok: true },
      ...(notice ? { notice } : {}),
      ...(links.length ? { links } : {}),
      ...(dispatched.next ? { next: dispatched.next } : {}),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    // GET /api/v1/<resource>/<id> for an id that is not theirs or not there is
    // a 404, like any address with nothing at it, and the caller's typo is not
    // an error the instance made, so it stays out of admin_recent_errors.
    if (path[0] !== "tools" && path.length === 2 && /^no \w+ with id|not found/i.test(message)) {
      return json({ error: message }, 404);
    }
    await recordSystemEvent({ source: "api", message, detail: toolName, userEmail: caller.user.email });
    return json({ error: message }, 422);
  }
}

type Params = { params: Promise<{ path?: string[] }> };

export async function GET(request: Request, { params }: Params) {
  return handle(request, (await params).path ?? []);
}

export async function POST(request: Request, { params }: Params) {
  return handle(request, (await params).path ?? []);
}

export async function OPTIONS() {
  return new Response(null, { status: 204, headers: HEADERS });
}
