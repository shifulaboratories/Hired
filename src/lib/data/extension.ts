import type { User } from "@prisma/client";
import { db } from "@/lib/db";
import { generateExtensionToken, isClaimed } from "@/lib/auth";
import { getProfile, listRoles } from "@/lib/data/me";
import { companyKey } from "@/lib/company";
import { jobUrlKey } from "@/lib/answer-match";
import { pathsInto } from "@/lib/data/network";

/**
 * The browser extension's credential, and the reads it is allowed.
 *
 * A third kind of key, between the two that exist. A connection URL is full
 * read and write over a workspace, which is too much to leave in a browser
 * extension's storage on every job board someone visits. A capture link can
 * read nothing at all, which is too little to fill a form. This one reads the
 * profile's contact lines and the answers bank, says whether a posting or a
 * company is already on the board and who the person knows there, adds a
 * posting to the wishlist, and records that an answer was used. Nothing else,
 * and every one of those goes through a function in this directory that takes
 * the userId the key resolved to.
 *
 * Minted only on request, like the capture link: an unwanted key is an address
 * that reads someone's phone number and nobody asked for it.
 */

/** Generous for a person browsing boards; a ceiling for anyone who found the key. */
const REQUESTS_PER_HOUR = 600;
const WINDOW_MS = 60 * 60 * 1000;
const LAST_USED_RESOLUTION_MS = 60 * 1000;

export type ExtensionKeyView = {
  exists: boolean;
  /** What to paste into the extension: the instance's address and the key in one. Empty when none. */
  url: string;
  lastUsedAt: Date | null;
  lastUsedFrom: string;
  createdAt: Date | null;
  note: string;
};

const NO_HOST =
  "This instance has no public URL set, so there is no address to build the key from. An admin sets it under Admin → Configuration.";

function view(
  row: { token: string; lastUsedAt: Date | null; lastUsedFrom: string; createdAt: Date } | null,
  baseUrl: string,
): ExtensionKeyView {
  if (!row) return { exists: false, url: "", lastUsedAt: null, lastUsedFrom: "", createdAt: null, note: "" };
  const base = baseUrl.trim().replace(/\/+$/, "");
  const url = base ? `${base}/api/extension/${row.token}` : "";
  return {
    exists: true,
    url,
    lastUsedAt: row.lastUsedAt,
    lastUsedFrom: row.lastUsedFrom,
    createdAt: row.createdAt,
    note: url ? "" : NO_HOST,
  };
}

export async function getExtensionKey(userId: string, baseUrl: string): Promise<ExtensionKeyView> {
  return view(await db.extensionKey.findUnique({ where: { userId } }), baseUrl);
}

/** Mints one, or replaces the token on the row that exists. The old key dies at once. */
export async function mintExtensionKey(userId: string, baseUrl: string): Promise<ExtensionKeyView> {
  const token = generateExtensionToken();
  const row = await db.extensionKey.upsert({
    where: { userId },
    create: { userId, token },
    update: { token, windowStartedAt: new Date(), windowCount: 0 },
  });
  return view(row, baseUrl);
}

export async function revokeExtensionKey(userId: string): Promise<{ revoked: boolean }> {
  const { count } = await db.extensionKey.deleteMany({ where: { userId } });
  return { revoked: count > 0 };
}

/**
 * The endpoint's way in, and the only function here without a userId: finding
 * one is its job, exactly as userByCaptureToken and userByMcpToken do. It also
 * claims a slot in the hourly window, so a request over the limit resolves to
 * `limited` rather than to a person.
 */
export async function userByExtensionToken(
  token: string | null | undefined,
  userAgent = "",
): Promise<{ user: User; limited: boolean } | null> {
  if (!token || !token.startsWith("ext_")) return null;
  const key = await db.extensionKey.findUnique({ where: { token }, include: { user: true } });
  if (!key) return null;
  const { user } = key;
  if (!user.isActive || !isClaimed(user)) return null;

  const now = Date.now();
  const expired = now - key.windowStartedAt.getTime() >= WINDOW_MS;
  if (!expired && key.windowCount >= REQUESTS_PER_HOUR) return { user, limited: true };
  const stale = !key.lastUsedAt || now - key.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS;
  await db.extensionKey.update({
    where: { id: key.id },
    data: {
      ...(expired ? { windowStartedAt: new Date(now), windowCount: 1 } : { windowCount: { increment: 1 } }),
      ...(stale ? { lastUsedAt: new Date(now), lastUsedFrom: userAgent.slice(0, 200) } : {}),
    },
  });
  return { user, limited: false };
}

/**
 * What a form asks for at the top: names, how to reach you, links, and where
 * you work now. The profile's long-form background and summary are not here —
 * a form field is not where those go, and the less this key reads the better.
 */
export async function extensionProfile(userId: string) {
  const [profile, roles] = await Promise.all([getProfile(userId), listRoles(userId)]);
  const fullName = profile.fullName.trim();
  const parts = fullName.split(/\s+/).filter(Boolean);
  const current = roles.find((role) => role.isCurrent) ?? null;
  return {
    fullName,
    firstName: parts[0] ?? "",
    lastName: parts.length > 1 ? parts[parts.length - 1] : "",
    email: profile.email,
    phone: profile.phone,
    location: profile.location,
    website: profile.website,
    linkedin: profile.linkedin,
    github: profile.github,
    twitter: profile.twitter,
    headline: profile.headline,
    currentCompany: current?.company ?? "",
    currentTitle: current?.title ?? "",
  };
}

/**
 * The badges: is this posting (or this company) already on the board, and who
 * do I know there.
 *
 * The posting matches on its URL reduced to the job (jobUrlKey), the company on
 * companyKey — the same key that spots a duplicate employer elsewhere. Archived
 * companies, applications and contacts are left out, by hand, on every read.
 */
export async function postingStatus(userId: string, input: { url?: string; company?: string }) {
  const wantedUrl = jobUrlKey(input.url ?? "");
  const wantedCompany = companyKey(input.company ?? "");

  const applications = await db.application.findMany({
    where: { userId, archivedAt: null, company: { archivedAt: null } },
    select: {
      id: true,
      roleTitle: true,
      stage: true,
      jobUrl: true,
      appliedAt: true,
      companyId: true,
      company: { select: { name: true } },
    },
  });
  const samePosting = wantedUrl ? applications.filter((row) => jobUrlKey(row.jobUrl) === wantedUrl) : [];
  const companyIds = new Set<string>(samePosting.map((row) => row.companyId));
  if (wantedCompany) {
    const companies = await db.company.findMany({
      where: { userId, archivedAt: null },
      select: { id: true, name: true },
    });
    for (const company of companies) if (companyKey(company.name) === wantedCompany) companyIds.add(company.id);
  }
  const atCompany = applications.filter((row) => companyIds.has(row.companyId) && !samePosting.includes(row));

  // Who you know there: the same ranked paths "who do I know there" reads —
  // contacts filed at the company and LinkedIn connections who list it — so the
  // badge and the company page never disagree. Warmest first, five at most.
  const company = input.company?.trim() || samePosting[0]?.company.name || "";
  const paths = company ? await pathsInto(userId, { company }) : null;
  const people = (paths?.paths ?? []).slice(0, 5).map((path) => ({
    name: path.name,
    title: path.title,
    warmth: path.warmth,
    contactId: path.contactId,
    linkedin: path.linkedin,
  }));

  const shape = (row: (typeof applications)[number]) => ({
    id: row.id,
    company: row.company.name,
    roleTitle: row.roleTitle,
    stage: row.stage,
    appliedAt: row.appliedAt,
  });
  return {
    posting: samePosting.map(shape),
    company: atCompany.map(shape),
    people,
    peopleTotal: paths?.total ?? 0,
  };
}
