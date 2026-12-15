/**
 * Structured results (`outputSchema` + `structuredContent`) for the few tools
 * whose shape is worth promising, and the in-chat widget that draws them.
 *
 * Skipped in December 2026 for two reasons, both still true and both answered
 * here rather than ignored:
 *
 * 1. Doubling. Several clients hand the model both the text block and the
 *    structured copy. So only three tools carry one: pipeline_stats (a dozen
 *    numbers), list_applications (rows that are already lean) and
 *    get_application, whose structured copy is a CARD — the fields the widget
 *    draws, no posting text, five recent events — while the text block stays
 *    the whole record. A full application with a 20,000-character posting is
 *    never sent twice.
 * 2. Drift. An `outputSchema` that stops matching its handler fails the call on
 *    a client that validates. So the schema is checked against real results in
 *    tools/probe-edges.mjs on the sample workspace, with schemaErrors below,
 *    and a handler change that breaks one fails the gate before it ships.
 *
 * The widget is an MCP App (the io.modelcontextprotocol/ui extension): a host
 * that supports it renders ui://hired/pipeline in a sandboxed frame next to
 * the tool call and passes it the structured result. It is a static page,
 * served by resources/read like any other resource, and every action it takes
 * — opening an application, moving its stage — is an ordinary tools/call
 * through the host, so the transport stays exactly as stateless as before.
 * A host without the extension ignores the `_meta.ui` key and sees what it
 * always saw.
 */
import type { McpContext } from "@/lib/mcp/tools";
import { widgetHtml } from "@/lib/mcp/widget";

export const WIDGET_URI = "ui://hired/pipeline";
export const WIDGET_MIME = "text/html;profile=mcp-app";

type Json = Record<string, unknown>;

const STAGES = ["WISHLIST", "APPLIED", "INTERVIEWING", "OFFER", "ACCEPTED", "LOST"];

const str = { type: "string" };
const strOrNull = { type: ["string", "null"] };
const numOrNull = { type: ["number", "null"] };

const companyShape = {
  type: "object",
  properties: { id: str, name: str, website: str },
  required: ["id", "name"],
};

/** One row of the board: what list_applications returns, in the parts the widget reads. */
const rowShape = {
  type: "object",
  properties: {
    id: str,
    roleTitle: str,
    stage: { type: "string", enum: STAGES },
    company: companyShape,
    location: str,
    workMode: str,
    salaryRange: str,
    interviewRound: numOrNull,
    appliedAt: strOrNull,
    nextFollowUpAt: strOrNull,
    daysInStage: numOrNull,
    quietDays: numOrNull,
    lastTouchAt: strOrNull,
  },
  required: ["id", "roleTitle", "stage", "company"],
};

const cardShape = {
  type: "object",
  properties: {
    id: str,
    url: str,
    roleTitle: str,
    stage: { type: "string", enum: STAGES },
    company: companyShape,
    location: str,
    workMode: str,
    salaryRange: str,
    jobUrl: str,
    interviewRound: numOrNull,
    roundLabel: str,
    appliedAt: strOrNull,
    nextFollowUpAt: strOrNull,
    quietDays: numOrNull,
    lastTouchAt: strOrNull,
    notes: str,
    offers: { type: "number" },
    openTasks: {
      type: "array",
      items: { type: "object", properties: { id: str, title: str, dueAt: strOrNull }, required: ["id", "title"] },
    },
    contacts: {
      type: "array",
      items: { type: "object", properties: { id: str, name: str, title: str }, required: ["id", "name"] },
    },
    recent: {
      type: "array",
      items: {
        type: "object",
        properties: { type: str, body: str, occurredAt: strOrNull },
        required: ["type", "occurredAt"],
      },
    },
  },
  required: ["id", "url", "roleTitle", "stage", "company", "openTasks", "contacts", "recent"],
};

type Structured = {
  outputSchema: Json;
  /** The structured copy of a result. Never the text block, which is unchanged. */
  structure: (data: unknown, ctx: McpContext) => Json;
  /** Drawn by the widget, on a host that renders MCP Apps. */
  widget?: true;
};

/** Plain JSON: dates as ISO strings, which is what the text block carries too. */
function plain<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_key, val) => (val instanceof Date ? val.toISOString() : val)));
}

const trim = (text: unknown, max: number) => {
  const value = typeof text === "string" ? text : "";
  return value.length > max ? `${value.slice(0, max).trimEnd()}…` : value;
};

/** get_application's record, as the card the widget draws. */
function applicationCard(app: Json, ctx: McpContext): Json {
  const company = (app.company ?? {}) as Json;
  const tasks = (app.tasks ?? []) as Json[];
  const contacts = (app.contacts ?? []) as Json[];
  const activities = (app.activities ?? []) as Json[];
  return plain({
    id: app.id,
    url: `${ctx.baseUrl}/applications/${app.id}`,
    roleTitle: app.roleTitle,
    stage: app.stage,
    company: { id: company.id, name: company.name, website: company.website ?? "" },
    location: app.location ?? "",
    workMode: app.workMode ?? "",
    salaryRange: app.salaryRange ?? "",
    jobUrl: app.jobUrl ?? "",
    interviewRound: app.interviewRound ?? null,
    roundLabel: app.roundLabel ?? "",
    appliedAt: app.appliedAt ?? null,
    nextFollowUpAt: app.nextFollowUpAt ?? null,
    quietDays: app.quietDays ?? null,
    lastTouchAt: app.lastTouchAt ?? null,
    notes: trim(app.notes, 280),
    offers: Array.isArray(app.offers) ? app.offers.length : 0,
    openTasks: tasks
      .filter((task) => !task.done)
      .slice(0, 5)
      .map((task) => ({ id: task.id, title: task.title, dueAt: task.dueAt ?? null })),
    contacts: contacts.slice(0, 5).map((contact) => ({ id: contact.id, name: contact.name, title: contact.title ?? "" })),
    recent: activities
      .slice(0, 5)
      .map((activity) => ({ type: activity.type, body: trim(activity.body, 200), occurredAt: activity.occurredAt ?? null })),
  });
}

export const STRUCTURED: Record<string, Structured> = {
  pipeline_stats: {
    outputSchema: {
      type: "object",
      properties: {
        counts: {
          type: "object",
          properties: Object.fromEntries(STAGES.map((stage) => [stage, { type: "number" }])),
          required: STAGES,
        },
        total: { type: "number" },
        active: { type: "number" },
        thisWeek: { type: "number" },
        interviews: { type: "number" },
        deepestRound: { type: "number" },
        offers: { type: "number" },
        tasksOpen: { type: "number" },
        followUpsDue: { type: "number" },
        responseRate: { type: "number" },
        responseRateBasis: { type: "number" },
      },
      required: ["counts", "total", "active", "responseRate", "responseRateBasis"],
    },
    structure: (data) => plain(data as Json),
  },
  list_applications: {
    outputSchema: {
      type: "object",
      properties: {
        applications: { type: "array", items: rowShape },
        truncated: { type: "string", description: "Present when the list was cut off; says how many there were." },
        url: { type: "string", description: "The board in the web app." },
      },
      required: ["applications", "url"],
    },
    structure: (data, ctx) => plain({ applications: data as unknown[], url: `${ctx.baseUrl}/applications` }),
    widget: true,
  },
  get_application: {
    outputSchema: cardShape,
    structure: (data, ctx) => applicationCard(data as Json, ctx),
    widget: true,
  },
};

/** What tools/list adds to one tool, or nothing. */
export function listedExtras(name: string): { outputSchema?: Json; ui?: Json } {
  const entry = STRUCTURED[name];
  if (!entry) return {};
  return {
    outputSchema: entry.outputSchema,
    ...(entry.widget ? { ui: { resourceUri: WIDGET_URI } } : {}),
  };
}

/**
 * The structured copy of one result. A list cut off by its cap arrives with its
 * notice split away, so the notice is passed back in as `truncated`.
 */
export function structuredFor(name: string, data: unknown, notice: string | null, ctx: McpContext): Json | null {
  const entry = STRUCTURED[name];
  if (!entry || data === undefined || data === null) return null;
  // A dry run or an error-shaped answer is not the promised shape; send none
  // rather than a copy that fails the schema.
  if (name === "list_applications" && !Array.isArray(data)) return null;
  const structured = entry.structure(data, ctx);
  return notice ? { ...structured, truncated: notice } : structured;
}

/** The widget as a resource listing entry. */
export const WIDGET_RESOURCE = {
  uri: WIDGET_URI,
  name: "pipeline-widget",
  title: "Pipeline board",
  description: "The board and application cards drawn next to list_applications and get_application, on hosts that render MCP Apps.",
  mimeType: WIDGET_MIME,
};

/** resources/read for the widget. */
export function readWidget() {
  return {
    uri: WIDGET_URI,
    mimeType: WIDGET_MIME,
    text: widgetHtml(),
    _meta: {
      ui: {
        prefersBorder: true,
        // Everything is inline and every action goes through the host, so the
        // frame needs no network at all. Links out open through ui/open-link,
        // to the url each structured result carries.
        csp: { connectDomains: [], resourceDomains: [] },
      },
    },
  };
}

// ---------------------------------------------------------------------------
// The schema check the probe runs
// ---------------------------------------------------------------------------

/**
 * The JSON Schema subset these schemas use — type (or a list of types),
 * properties, required, items, enum — checked against a value. Not a general
 * validator and not meant to become one; a schema here that needs more than
 * this is a schema too clever to keep in step with a handler.
 */
export function schemaErrors(schema: Json, value: unknown, at = "$"): string[] {
  const errors: string[] = [];
  const types = schema.type === undefined ? [] : Array.isArray(schema.type) ? schema.type : [schema.type];
  const actual =
    value === null ? "null" : Array.isArray(value) ? "array" : typeof value === "number" ? "number" : typeof value;
  if (types.length && !types.includes(actual) && !(actual === "number" && types.includes("integer"))) {
    return [`${at}: expected ${types.join(" or ")}, got ${actual}`];
  }
  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) errors.push(`${at}: ${String(value)} is not one of ${schema.enum.join(", ")}`);
  if (actual === "object" && value) {
    const record = value as Json;
    for (const key of (schema.required as string[] | undefined) ?? []) {
      if (!(key in record) || record[key] === undefined) errors.push(`${at}.${key}: missing`);
    }
    for (const [key, sub] of Object.entries((schema.properties as Record<string, Json> | undefined) ?? {})) {
      if (record[key] !== undefined) errors.push(...schemaErrors(sub, record[key], `${at}.${key}`));
    }
  }
  if (actual === "array" && schema.items) {
    (value as unknown[]).forEach((item, index) => errors.push(...schemaErrors(schema.items as Json, item, `${at}[${index}]`)));
  }
  return errors;
}
