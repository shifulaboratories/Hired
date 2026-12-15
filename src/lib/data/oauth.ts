import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { OAuthClient } from "@prisma/client";
import { db } from "@/lib/db";
import {
  OAUTH_ACCESS_PREFIX,
  OAUTH_CODE_PREFIX,
  OAUTH_REFRESH_PREFIX,
  generateMcpToken,
  generateOAuthSecret,
  hashOAuthSecret,
  isClaimed,
} from "@/lib/auth";
import { guardedFetch } from "@/lib/safe-fetch";

/**
 * OAuth 2.1 for the MCP endpoint, so a client can connect by signing the person
 * in rather than by having them paste a URL with a token in it. This is what the
 * Claude connector directory requires, and what every MCP client that speaks
 * the 2025-06 or later authorization spec tries first.
 *
 * The shape, in one paragraph: the server is its own authorization server.
 * /.well-known/oauth-protected-resource names it, /.well-known/oauth-authorization-server
 * describes it. A client identifies itself by registering (RFC 7591, id hoc_…)
 * or by a Client ID Metadata Document (its client_id is an https URL we read).
 * The person signs in, sees the consent screen at /oauth/authorize, and an
 * approval makes — or reuses — an ordinary McpConnection row for that client,
 * on the STARTER scope like every new connection. The code goes back to the
 * client, which trades it (with its PKCE verifier) for an access token of an
 * hour and a refresh token of ninety days that rotates on every use.
 *
 * Why a connection row rather than a parallel token world: everything that
 * already governs a connection — the scope switch, the name in Settings, "delete
 * this", the change log's connection name, suspension of the account — then
 * governs an OAuth sign-in for free. Deleting the connection cascades to its
 * tokens, and that is revocation.
 *
 * Tenant isolation: OAuthClient is instance-level (a client's description of
 * itself, the same for every person), like Setting. The functions that touch a
 * person's data take their userId first, as everywhere else; the token
 * endpoint's functions take a code or token instead, because that IS the
 * credential that names the person, exactly as userByMcpToken takes a token.
 */

const CODE_TTL_MS = 10 * 60_000;
const ACCESS_TTL_S = 60 * 60;
const REFRESH_TTL_MS = 90 * 24 * 60 * 60_000;
/** A metadata document is re-read once its cached copy is a day old. */
const CIMD_TTL_MS = 24 * 60 * 60_000;
/** A registration nobody completes a sign-in with is cleared after a day. */
const UNUSED_CLIENT_TTL_MS = 24 * 60 * 60_000;
const MAX_REDIRECT_URIS = 10;
const MAX_CONNECTIONS = 20;

export const OAUTH_SCOPES = ["mcp", "offline_access"] as const;
export const MCP_PATH = "/api/mcp";

export class OAuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

// ---------------------------------------------------------------------------
// Discovery
// ---------------------------------------------------------------------------

/** The issuer is the instance's own origin, with no path and no trailing slash. */
export function issuerFor(baseUrl: string) {
  return baseUrl.replace(/\/+$/, "");
}

export function resourceFor(baseUrl: string) {
  return `${issuerFor(baseUrl)}${MCP_PATH}`;
}

export function protectedResourceMetadata(baseUrl: string) {
  const issuer = issuerFor(baseUrl);
  return {
    resource: resourceFor(baseUrl),
    authorization_servers: [issuer],
    scopes_supported: [...OAUTH_SCOPES],
    bearer_methods_supported: ["header"],
    resource_name: "Hired",
    resource_documentation: "https://docs.hired.tools",
  };
}

export function authorizationServerMetadata(baseUrl: string) {
  const issuer = issuerFor(baseUrl);
  return {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/api/oauth/token`,
    registration_endpoint: `${issuer}/api/oauth/register`,
    revocation_endpoint: `${issuer}/api/oauth/revoke`,
    scopes_supported: [...OAUTH_SCOPES],
    response_types_supported: ["code"],
    response_modes_supported: ["query"],
    grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"],
    token_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    revocation_endpoint_auth_methods_supported: ["none", "client_secret_post", "client_secret_basic"],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: "https://docs.hired.tools/connect#sign-in-instead-of-pasting-a-url",
  };
}

// ---------------------------------------------------------------------------
// Clients
// ---------------------------------------------------------------------------

function cleanName(value: unknown, fallback: string) {
  const name = typeof value === "string" ? value.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 80) : "";
  return name || fallback;
}

/**
 * Where a client may be sent back to. https anywhere, or plain http only to
 * this machine (a native client's loopback listener, RFC 8252). Custom schemes
 * (`cursor://…`, `vscode://…`) are allowed too, since desktop editors use them;
 * `javascript:`, `data:` and friends never are.
 */
function checkRedirectUri(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 2000) {
    throw new OAuthError("invalid_redirect_uri", "Every redirect_uri must be a URL.");
  }
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new OAuthError("invalid_redirect_uri", `Not a URL: ${raw.slice(0, 100)}`);
  }
  if (url.hash) throw new OAuthError("invalid_redirect_uri", "A redirect_uri cannot carry a fragment.");
  const scheme = url.protocol.replace(/:$/, "");
  if (scheme === "https") return raw;
  if (scheme === "http") {
    if (isLoopback(url.hostname)) return raw;
    throw new OAuthError("invalid_redirect_uri", "Plain http is only allowed to localhost.");
  }
  if (["javascript", "data", "file", "vbscript", "blob", "about"].includes(scheme)) {
    throw new OAuthError("invalid_redirect_uri", `The ${scheme}: scheme cannot be a redirect_uri.`);
  }
  if (!/^[a-z][a-z0-9+.-]*$/.test(scheme)) {
    throw new OAuthError("invalid_redirect_uri", "That redirect_uri has an unusable scheme.");
  }
  return raw;
}

function isLoopback(hostname: string) {
  return hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]";
}

/**
 * Exact match, except that a loopback redirect matches on any port: a native
 * client (Claude Code among them) listens on an ephemeral port that changes
 * every session, and registers `http://localhost/callback` once. RFC 8252 §7.3
 * asks this for 127.0.0.1; Claude's docs ask the same of localhost.
 */
export function redirectUriAllowed(registered: string[], candidate: string) {
  if (registered.includes(candidate)) return true;
  let asked: URL;
  try {
    asked = new URL(candidate);
  } catch {
    return false;
  }
  if (asked.protocol !== "http:" || !isLoopback(asked.hostname)) return false;
  return registered.some((entry) => {
    try {
      const known = new URL(entry);
      return (
        known.protocol === "http:" &&
        known.hostname === asked.hostname &&
        known.pathname === asked.pathname &&
        known.search === asked.search
      );
    } catch {
      return false;
    }
  });
}

/** RFC 7591 dynamic registration. Returns the response body to send. */
export async function registerClient(body: Record<string, unknown>) {
  const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris : [];
  if (uris.length === 0) {
    throw new OAuthError("invalid_redirect_uri", "redirect_uris is required and must list at least one URL.");
  }
  if (uris.length > MAX_REDIRECT_URIS) {
    throw new OAuthError("invalid_redirect_uri", `At most ${MAX_REDIRECT_URIS} redirect_uris.`);
  }
  const redirectUris = uris.map(checkRedirectUri);

  const grantTypes = Array.isArray(body.grant_types) ? body.grant_types : ["authorization_code"];
  if (!grantTypes.includes("authorization_code")) {
    throw new OAuthError("invalid_client_metadata", "Only the authorization_code grant (with refresh_token) is offered.");
  }
  const responseTypes = Array.isArray(body.response_types) ? body.response_types : ["code"];
  if (!responseTypes.every((type) => type === "code")) {
    throw new OAuthError("invalid_client_metadata", "Only response_type code is offered.");
  }

  const method = typeof body.token_endpoint_auth_method === "string" ? body.token_endpoint_auth_method : "none";
  if (!["none", "client_secret_post", "client_secret_basic"].includes(method)) {
    throw new OAuthError(
      "invalid_client_metadata",
      "token_endpoint_auth_method must be none, client_secret_post or client_secret_basic.",
    );
  }

  void sweepOAuth().catch(() => {});

  const clientId = `hoc_${randomBytes(16).toString("hex")}`;
  const secret = method === "none" ? null : `hcs_${randomBytes(32).toString("base64url")}`;
  const name = cleanName(body.client_name, "MCP client");
  const created = await db.oAuthClient.create({
    data: {
      clientId,
      name,
      redirectUris,
      tokenEndpointAuthMethod: method,
      clientSecretHash: secret ? hashOAuthSecret(secret) : "",
    },
  });

  return {
    client_id: clientId,
    ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    client_id_issued_at: Math.floor(created.createdAt.getTime() / 1000),
    client_name: name,
    redirect_uris: redirectUris,
    grant_types: ["authorization_code", "refresh_token"],
    response_types: ["code"],
    token_endpoint_auth_method: method,
  };
}

/** An https URL with a path is a Client ID Metadata Document; anything else is a registered id. */
export function isMetadataDocumentId(clientId: string) {
  try {
    const url = new URL(clientId);
    return url.protocol === "https:" && url.pathname !== "/" && !url.hash && !url.username;
  } catch {
    return false;
  }
}

/**
 * The client a request names, or null when there is no such client. A
 * metadata document is fetched on first sight and again once a day; a failed
 * re-read keeps the last good copy rather than locking everyone out because
 * the client's site hiccupped.
 */
export async function resolveClient(clientId: string): Promise<OAuthClient | null> {
  if (!clientId || clientId.length > 2000) return null;
  const known = await db.oAuthClient.findUnique({ where: { clientId } });
  if (!isMetadataDocumentId(clientId)) return known;

  const fresh = known?.fetchedAt && Date.now() - known.fetchedAt.getTime() < CIMD_TTL_MS;
  if (known && fresh) return known;

  try {
    const doc = await fetchMetadataDocument(clientId);
    return await db.oAuthClient.upsert({
      where: { clientId },
      create: { clientId, ...doc, metadataDocument: true, fetchedAt: new Date() },
      update: { ...doc, fetchedAt: new Date() },
    });
  } catch (error) {
    if (known) return known;
    throw error instanceof OAuthError
      ? error
      : new OAuthError("invalid_client", "Could not read that client's metadata document.");
  }
}

async function fetchMetadataDocument(clientId: string) {
  const { response } = await guardedFetch(clientId, {
    headers: { Accept: "application/json" },
    timeoutMs: 5_000,
    httpsOnly: true,
  });
  if (!response.ok) throw new OAuthError("invalid_client", `The client's metadata document answered ${response.status}.`);
  const text = await response.text();
  if (text.length > 20_000) throw new OAuthError("invalid_client", "The client's metadata document is too large.");
  let doc: Record<string, unknown>;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new OAuthError("invalid_client", "The client's metadata document is not JSON.");
  }
  if (doc.client_id !== clientId) {
    throw new OAuthError("invalid_client", "The metadata document's client_id does not match its own URL.");
  }
  const uris = Array.isArray(doc.redirect_uris) ? doc.redirect_uris.slice(0, MAX_REDIRECT_URIS) : [];
  if (uris.length === 0) throw new OAuthError("invalid_client", "The metadata document lists no redirect_uris.");
  // A document client is public here: we offer it no way to prove a secret
  // (no private_key_jwt), so PKCE is the whole of its proof, as the spec intends.
  return {
    name: cleanName(doc.client_name, new URL(clientId).hostname),
    redirectUris: uris.map(checkRedirectUri),
    tokenEndpointAuthMethod: "none",
    clientSecretHash: "",
  };
}

/**
 * Check a confidential client's secret, from either the form body or HTTP
 * Basic. A public client passes with no secret; a confidential one without its
 * secret does not.
 */
export function authenticateClient(
  client: OAuthClient,
  presented: { secret: string | null },
) {
  if (client.tokenEndpointAuthMethod === "none") return true;
  if (!presented.secret || !client.clientSecretHash) return false;
  const actual = Buffer.from(hashOAuthSecret(presented.secret), "hex");
  const expected = Buffer.from(client.clientSecretHash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// ---------------------------------------------------------------------------
// The authorization request
// ---------------------------------------------------------------------------

export type AuthorizeParams = {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  state?: string;
  scope?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  resource?: string;
};

export type CheckedAuthorize = {
  client: OAuthClient;
  redirectUri: string;
  state: string;
  scope: string;
  codeChallenge: string;
  resource: string;
};

/**
 * Validate an authorization request. Two kinds of failure, as RFC 6749 §4.1.2.1
 * requires: before the client and redirect are known good, the error is shown
 * to the person and nobody is redirected anywhere (`redirectable: false`);
 * after, it goes back to the client.
 */
export async function checkAuthorizeRequest(
  params: AuthorizeParams,
  baseUrl: string,
): Promise<{ ok: true; request: CheckedAuthorize } | { ok: false; redirectable: boolean; error: string; message: string; redirectUri?: string; state?: string }> {
  const clientId = params.client_id ?? "";
  let client: OAuthClient | null;
  try {
    client = await resolveClient(clientId);
  } catch (error) {
    return { ok: false, redirectable: false, error: "invalid_client", message: error instanceof Error ? error.message : "Unknown client." };
  }
  if (!client) {
    return {
      ok: false,
      redirectable: false,
      error: "invalid_client",
      message: "This app is not registered with Hired, or its registration has expired. Go back and connect again.",
    };
  }
  const registered = client.redirectUris;
  const redirectUri = params.redirect_uri ?? (registered.length === 1 ? registered[0] : "");
  if (!redirectUri || !redirectUriAllowed(registered, redirectUri)) {
    return {
      ok: false,
      redirectable: false,
      error: "invalid_request",
      message: "The address this app asked to be sent back to is not one it registered.",
    };
  }

  const state = params.state ?? "";
  const back = (error: string, message: string) =>
    ({ ok: false, redirectable: true, error, message, redirectUri, state }) as const;

  if (params.response_type !== "code") return back("unsupported_response_type", "Only response_type=code is supported.");
  if (!params.code_challenge || params.code_challenge_method !== "S256") {
    return back("invalid_request", "PKCE is required: send code_challenge with code_challenge_method=S256.");
  }
  if (!/^[A-Za-z0-9_-]{43,128}$/.test(params.code_challenge)) {
    return back("invalid_request", "code_challenge is not a base64url SHA-256 digest.");
  }
  if (params.resource && !resourceMatches(params.resource, baseUrl)) {
    return back("invalid_target", `This server can only issue tokens for ${resourceFor(baseUrl)}.`);
  }

  return {
    ok: true,
    request: {
      client,
      redirectUri,
      state,
      scope: grantedScope(params.scope),
      codeChallenge: params.code_challenge,
      resource: params.resource ? resourceFor(baseUrl) : "",
    },
  };
}

/** RFC 8707: the MCP endpoint, or the bare origin some clients send instead. */
function resourceMatches(resource: string, baseUrl: string) {
  const clean = resource.replace(/\/+$/, "");
  return clean === resourceFor(baseUrl) || clean === issuerFor(baseUrl);
}

/** Unknown scopes are dropped rather than refused: there is only one real permission. */
function grantedScope(requested: string | undefined) {
  const asked = (requested ?? "").split(/\s+/).filter(Boolean);
  const kept = OAUTH_SCOPES.filter((scope) => asked.includes(scope));
  return (kept.includes("mcp") ? kept : ["mcp", ...kept]).join(" ");
}

export function redirectWith(redirectUri: string, params: Record<string, string>) {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value) url.searchParams.set(key, value);
  }
  return url.toString();
}

/** Which setup card in Settings an OAuth client's connection should show. */
function catalogClientFor(name: string, clientId: string) {
  const text = `${name} ${clientId}`.toLowerCase();
  if (text.includes("claude code") || text.includes("claude-code")) return "claude-code";
  if (text.includes("claude") || text.includes("anthropic")) return "claude";
  if (text.includes("chatgpt") || text.includes("openai")) return "chatgpt";
  if (text.includes("cursor")) return "cursor";
  if (text.includes("windsurf")) return "windsurf";
  if (text.includes("visual studio code") || text.includes("vscode")) return "vscode";
  return "other";
}

/**
 * A client that registers itself registers again on every fresh connection
 * (Claude does: a new client_id each time someone reconnects). Matching on the
 * client_id alone would add a connection row per reconnect until the person
 * hit the cap. So a registration with the same name and the same redirect
 * addresses as one this person already approved takes over that connection,
 * keeping its scope and its place in Settings. Only ever within one person's
 * own connections, and only after they said yes on the consent screen.
 */
async function sameAppConnection(userId: string, client: OAuthClient) {
  const mine = await db.mcpConnection.findMany({
    where: { userId, oauthClientId: { not: null } },
    orderBy: { createdAt: "asc" },
  });
  if (mine.length === 0) return null;
  const clients = await db.oAuthClient.findMany({
    where: { clientId: { in: mine.map((row) => row.oauthClientId!) } },
  });
  const key = (c: Pick<OAuthClient, "name" | "redirectUris">) => `${c.name}\n${[...c.redirectUris].sort().join(" ")}`;
  const wanted = key(client);
  const match = clients.find((c) => key(c) === wanted);
  return match ? (mine.find((row) => row.oauthClientId === match.clientId) ?? null) : null;
}

/**
 * The person said yes. Make or reuse their connection for this client and
 * mint a one-time code. Returns where to send the browser.
 *
 * One connection per client per person: signing in to Claude again from a
 * second device reuses the row, so its scope and name survive and Settings does
 * not fill up with copies.
 */
export async function approveAuthorization(userId: string, request: CheckedAuthorize, issuer: string) {
  const { client } = request;
  let connection =
    (await db.mcpConnection.findFirst({
      where: { userId, oauthClientId: client.clientId },
      orderBy: { createdAt: "asc" },
    })) ?? (await sameAppConnection(userId, client));
  if (connection && connection.oauthClientId !== client.clientId) {
    connection = await db.mcpConnection.update({
      where: { id: connection.id },
      data: { oauthClientId: client.clientId },
    });
  }
  if (!connection) {
    const count = await db.mcpConnection.count({ where: { userId } });
    if (count >= MAX_CONNECTIONS) {
      throw new Error(
        `You already have ${MAX_CONNECTIONS} connections. Delete one in Settings → Connections, then try again.`,
      );
    }
    connection = await db.mcpConnection.create({
      data: {
        userId,
        name: client.name.slice(0, 60),
        client: catalogClientFor(client.name, client.clientId),
        // The everyday set, like every new connection: an assistant widens it
        // with update_connection on the person's yes.
        scope: "STARTER",
        token: generateMcpToken(),
        oauthClientId: client.clientId,
      },
    });
  }

  const code = generateOAuthSecret(OAUTH_CODE_PREFIX);
  await db.oAuthGrant.create({
    data: {
      userId,
      connectionId: connection.id,
      clientId: client.clientId,
      codeHash: hashOAuthSecret(code),
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      scope: request.scope,
      resource: request.resource,
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    },
  });
  await db.oAuthClient.update({ where: { id: client.id }, data: { lastUsedAt: new Date() } });

  return redirectWith(request.redirectUri, { code, state: request.state, iss: issuer });
}

// ---------------------------------------------------------------------------
// The token endpoint
// ---------------------------------------------------------------------------

function s256(verifier: string) {
  return createHash("sha256").update(verifier).digest("base64url");
}

async function issueTokens(connectionId: string, clientId: string, scope: string) {
  const access = generateOAuthSecret(OAUTH_ACCESS_PREFIX);
  const refresh = generateOAuthSecret(OAUTH_REFRESH_PREFIX);
  const data = {
    accessHash: hashOAuthSecret(access),
    refreshHash: hashOAuthSecret(refresh),
    accessExpiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000),
    refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
  };
  await db.oAuthToken.create({ data: { ...data, connectionId, clientId, scope } });
  return {
    access_token: access,
    token_type: "Bearer",
    expires_in: ACCESS_TTL_S,
    refresh_token: refresh,
    scope,
  };
}

async function clientFor(clientId: string, secret: string | null) {
  let client: OAuthClient | null = null;
  try {
    client = await resolveClient(clientId);
  } catch {
    client = null;
  }
  if (!client || !authenticateClient(client, { secret })) {
    throw new OAuthError("invalid_client", "Client authentication failed.", 401);
  }
  return client;
}

/** True while the account behind a connection may still be used. */
async function connectionUsable(connectionId: string) {
  const connection = await db.mcpConnection.findUnique({ where: { id: connectionId }, include: { user: true } });
  return Boolean(connection && connection.user.isActive && isClaimed(connection.user));
}

export async function exchangeCode(input: {
  clientId: string;
  secret: string | null;
  code: string;
  redirectUri: string;
  codeVerifier: string;
  resource: string;
  baseUrl: string;
}) {
  const client = await clientFor(input.clientId, input.secret);
  if (!input.code) throw new OAuthError("invalid_request", "code is required.");
  const grant = await db.oAuthGrant.findUnique({ where: { codeHash: hashOAuthSecret(input.code) } });
  // Delete first and check the count: two racing exchanges of one code cannot
  // both get a token, because only one delete finds the row.
  const consumed = grant ? (await db.oAuthGrant.deleteMany({ where: { id: grant.id } })).count : 0;
  if (!grant || consumed === 0 || grant.expiresAt.getTime() < Date.now()) {
    throw new OAuthError("invalid_grant", "That authorization code is invalid, used or expired.");
  }
  if (grant.clientId !== client.clientId) throw new OAuthError("invalid_grant", "That code was issued to another client.");
  if (input.redirectUri && input.redirectUri !== grant.redirectUri) {
    throw new OAuthError("invalid_grant", "redirect_uri does not match the authorization request.");
  }
  if (!input.codeVerifier || !/^[A-Za-z0-9._~-]{43,128}$/.test(input.codeVerifier)) {
    throw new OAuthError("invalid_grant", "code_verifier is missing or malformed.");
  }
  if (s256(input.codeVerifier) !== grant.codeChallenge) {
    throw new OAuthError("invalid_grant", "code_verifier does not match the code_challenge.");
  }
  if (input.resource && !resourceMatches(input.resource, input.baseUrl)) {
    throw new OAuthError("invalid_target", `This server can only issue tokens for ${resourceFor(input.baseUrl)}.`);
  }
  if (!(await connectionUsable(grant.connectionId))) {
    throw new OAuthError("invalid_grant", "That account or connection is no longer available.");
  }
  return issueTokens(grant.connectionId, client.clientId, grant.scope);
}

export async function refreshTokens(input: { clientId: string; secret: string | null; refreshToken: string }) {
  const client = await clientFor(input.clientId, input.secret);
  if (!input.refreshToken?.startsWith(OAUTH_REFRESH_PREFIX)) {
    throw new OAuthError("invalid_grant", "That refresh token is invalid.");
  }
  const oldHash = hashOAuthSecret(input.refreshToken);
  const row = await db.oAuthToken.findUnique({ where: { refreshHash: oldHash } });
  if (!row || row.refreshExpiresAt.getTime() < Date.now() || row.clientId !== client.clientId) {
    throw new OAuthError("invalid_grant", "That refresh token is invalid, expired or revoked.");
  }
  if (!(await connectionUsable(row.connectionId))) {
    throw new OAuthError("invalid_grant", "That account or connection is no longer available.");
  }
  // Rotation, race-safe: only the request whose update still finds the old
  // hash wins; a replayed refresh token finds nothing.
  const access = generateOAuthSecret(OAUTH_ACCESS_PREFIX);
  const refresh = generateOAuthSecret(OAUTH_REFRESH_PREFIX);
  const { count } = await db.oAuthToken.updateMany({
    where: { id: row.id, refreshHash: oldHash },
    data: {
      accessHash: hashOAuthSecret(access),
      refreshHash: hashOAuthSecret(refresh),
      accessExpiresAt: new Date(Date.now() + ACCESS_TTL_S * 1000),
      refreshExpiresAt: new Date(Date.now() + REFRESH_TTL_MS),
    },
  });
  if (count === 0) throw new OAuthError("invalid_grant", "That refresh token was already used.");
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_S, refresh_token: refresh, scope: row.scope };
}

/**
 * RFC 7009. Revoking either token of a pair ends the pair; the connection row
 * stays, so its scope and name are there if the person signs in again. An
 * unknown token is not an error — the spec says to answer 200 either way.
 */
export async function revokeToken(input: { clientId: string; secret: string | null; token: string }) {
  const client = await clientFor(input.clientId, input.secret);
  if (!input.token) return;
  const hash = hashOAuthSecret(input.token);
  await db.oAuthToken.deleteMany({
    where: { clientId: client.clientId, OR: [{ accessHash: hash }, { refreshHash: hash }] },
  });
}

/** Expired codes and tokens, and registrations nobody ever finished a sign-in with. */
export async function sweepOAuth() {
  const now = new Date();
  await db.oAuthGrant.deleteMany({ where: { expiresAt: { lt: now } } });
  await db.oAuthToken.deleteMany({ where: { refreshExpiresAt: { lt: now } } });
  await db.oAuthClient.deleteMany({
    where: {
      metadataDocument: false,
      lastUsedAt: null,
      createdAt: { lt: new Date(now.getTime() - UNUSED_CLIENT_TTL_MS) },
    },
  });
  // A registration whose connection moved to a newer one of the same app, and
  // whose last refresh token has run out with it.
  const inUse = await db.mcpConnection.findMany({
    where: { oauthClientId: { not: null } },
    select: { oauthClientId: true },
    distinct: ["oauthClientId"],
  });
  await db.oAuthClient.deleteMany({
    where: {
      metadataDocument: false,
      lastUsedAt: { lt: new Date(now.getTime() - REFRESH_TTL_MS) },
      clientId: { notIn: inUse.map((row) => row.oauthClientId!) },
    },
  });
}
