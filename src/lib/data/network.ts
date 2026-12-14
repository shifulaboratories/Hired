import { db } from "@/lib/db";
import { createContact } from "@/lib/data/pipeline";
import { networkKey, rankPaths, warmthOf, type Warmth } from "@/lib/network";
import type { LinkedInConnection } from "@/lib/linkedin-archive";

/**
 * "Who do I know there": the people on file and the LinkedIn connections that
 * lead into a company, warmest first.
 *
 * Two sources, never blurred. A CONTACT is somebody this person filed — linked
 * to the company, or tagged and logged against. A CONNECTION is a row from
 * their own LinkedIn Connections.csv (NetworkConnection), matched on the
 * company name they had when the file was exported, which may be stale. Every
 * path says which it is, so nobody asks a stranger for a referral believing
 * they are a friend.
 *
 * Archived contacts and applications are excluded on every read, by hand.
 */

const MAX_CONNECTIONS = 5_000;
const PATHS_SHOWN = 12;

export type NetworkPath = {
  kind: "contact" | "connection";
  name: string;
  title: string;
  warmth: Warmth;
  why: string;
  quietDays: number | null;
  /** Set for a contact. */
  contactId: string | null;
  /** Set for a connection, which is not a contact yet. */
  connectionId: string | null;
  linkedin: string;
  email: string;
};

export type CompanyPaths = {
  company: { id: string | null; name: string };
  paths: NetworkPath[];
  /** How many there were before the list was cut to the warmest. */
  total: number;
  /** Every path counted by warmth, before the cut. */
  counts: Record<Warmth, number>;
  /** False when no LinkedIn connections were ever imported, which changes what an empty list means. */
  connectionsImported: boolean;
};

function daysSince(date: Date | null, now: Date): number | null {
  if (!date) return null;
  return Math.max(0, Math.floor((now.getTime() - date.getTime()) / 86_400_000));
}

async function connectionsImported(userId: string): Promise<boolean> {
  return (await db.networkConnection.count({ where: { userId } })) > 0;
}

/**
 * Paths into one company, named by id or by name. A name with no company on
 * file still finds LinkedIn connections, which is the point before applying.
 */
export async function pathsInto(
  userId: string,
  target: { companyId?: string; applicationId?: string; company?: string },
  now = new Date(),
): Promise<CompanyPaths> {
  let company: { id: string | null; name: string } | null = null;

  if (target.applicationId) {
    const application = await db.application.findFirst({
      where: { id: target.applicationId, userId, archivedAt: null },
      select: { company: { select: { id: true, name: true, archivedAt: true } } },
    });
    if (!application) throw new Error(`No application with id ${target.applicationId}.`);
    company = { id: application.company.id, name: application.company.name };
  } else if (target.companyId) {
    const found = await db.company.findFirst({
      where: { id: target.companyId, userId, archivedAt: null },
      select: { id: true, name: true },
    });
    if (!found) throw new Error(`No company with id ${target.companyId}.`);
    company = found;
  } else if (target.company?.trim()) {
    const wanted = networkKey(target.company);
    const live = await db.company.findMany({
      where: { userId, archivedAt: null },
      select: { id: true, name: true },
    });
    company = live.find((row) => networkKey(row.name) === wanted) ?? { id: null, name: target.company.trim() };
  }
  if (!company) throw new Error("Name a company, a company id or an application id.");

  const key = networkKey(company.name);
  const [contacts, connections, imported] = await Promise.all([
    company.id
      ? db.contact.findMany({
          where: { userId, archivedAt: null, companies: { some: { companyId: company.id } } },
          select: {
            id: true,
            name: true,
            title: true,
            email: true,
            linkedin: true,
            tags: { select: { tag: { select: { name: true } } } },
            referrals: { where: { status: { not: "DECLINED" } }, select: { id: true }, take: 1 },
            activities: { orderBy: { occurredAt: "desc" }, select: { occurredAt: true }, take: 1 },
          },
        })
      : Promise.resolve([]),
    key
      ? db.networkConnection.findMany({
          where: { userId, companyKey: key },
          orderBy: { name: "asc" },
          take: 200,
        })
      : Promise.resolve([]),
    connectionsImported(userId),
  ]);

  const paths: NetworkPath[] = [];
  const seenNames = new Set<string>();
  const seenLinks = new Set<string>();

  for (const contact of contacts) {
    const quietDays = daysSince(contact.activities[0]?.occurredAt ?? null, now);
    const { warmth, why } = warmthOf({
      kind: "contact",
      referred: contact.referrals.length > 0,
      quietDays,
      tags: contact.tags.map((row) => row.tag.name),
    });
    paths.push({
      kind: "contact",
      name: contact.name,
      title: contact.title,
      warmth,
      why,
      quietDays,
      contactId: contact.id,
      connectionId: null,
      linkedin: contact.linkedin,
      email: contact.email,
    });
    seenNames.add(contact.name.trim().toLowerCase());
    if (contact.linkedin) seenLinks.add(contact.linkedin.trim().toLowerCase());
  }

  for (const row of connections) {
    // Already a contact: the contact is the better row, and listing both
    // makes one person look like two ways in.
    if (seenNames.has(row.name.trim().toLowerCase())) continue;
    if (row.linkedin && seenLinks.has(row.linkedin.trim().toLowerCase())) continue;
    const { warmth, why } = warmthOf({ kind: "connection" });
    paths.push({
      kind: "connection",
      name: row.name,
      title: row.title,
      warmth,
      why: row.connectedOn ? `${why.slice(0, -1)} since ${row.connectedOn}.` : why,
      quietDays: null,
      contactId: null,
      connectionId: row.id,
      linkedin: row.linkedin,
      email: row.email,
    });
  }

  const ranked = rankPaths(paths);
  const counts: Record<Warmth, number> = { warm: 0, known: 0, cold: 0 };
  for (const path of ranked) counts[path.warmth] += 1;
  return {
    counts,
    company,
    paths: ranked.slice(0, PATHS_SHOWN),
    total: ranked.length,
    connectionsImported: imported,
  };
}

export type TargetPaths = {
  companies: {
    companyId: string;
    name: string;
    applications: number;
    warm: number;
    known: number;
    cold: number;
    best: { name: string; kind: "contact" | "connection"; warmth: Warmth } | null;
  }[];
  connectionsImported: boolean;
};

/**
 * Every company with an open application, and how many ways in each one has.
 * The "you know someone at three of your targets" read. Companies with no
 * path at all are left out; the count says how many were looked at.
 */
export async function pathsAcrossTargets(userId: string, now = new Date()): Promise<TargetPaths & { lookedAt: number }> {
  const open = await db.application.findMany({
    where: { userId, archivedAt: null, stage: { in: ["WISHLIST", "APPLIED", "INTERVIEWING", "OFFER"] } },
    select: { companyId: true, company: { select: { name: true, archivedAt: true } } },
  });
  const byCompany = new Map<string, { name: string; applications: number }>();
  for (const row of open) {
    if (row.company.archivedAt) continue;
    const entry = byCompany.get(row.companyId) ?? { name: row.company.name, applications: 0 };
    entry.applications += 1;
    byCompany.set(row.companyId, entry);
  }

  const companies: TargetPaths["companies"] = [];
  for (const [companyId, entry] of byCompany) {
    const result = await pathsInto(userId, { companyId }, now);
    if (result.total === 0) continue;
    const counts = result.counts;
    const best = result.paths[0];
    companies.push({
      companyId,
      name: entry.name,
      applications: entry.applications,
      ...counts,
      best: best ? { name: best.name, kind: best.kind, warmth: best.warmth } : null,
    });
  }
  companies.sort((a, b) => b.warm - a.warm || b.known - a.known || b.cold - a.cold || a.name.localeCompare(b.name));
  return { companies, connectionsImported: await connectionsImported(userId), lookedAt: byCompany.size };
}

/**
 * Replace this person's LinkedIn connections with a fresh export. The file is
 * the source of truth, so the old set goes rather than being merged with.
 */
export async function replaceConnections(
  userId: string,
  rows: LinkedInConnection[],
): Promise<{ stored: number; withCompany: number; capped: boolean }> {
  const clean = rows
    .map((row) => ({
      name: row.name.trim().slice(0, 200),
      title: row.title.trim().slice(0, 300),
      company: row.company.trim().slice(0, 200),
      email: row.email.trim().slice(0, 300),
      linkedin: row.linkedin.trim().slice(0, 500),
      connectedOn: row.connectedAt.trim().slice(0, 40),
    }))
    .filter((row) => row.name);
  const capped = clean.length > MAX_CONNECTIONS;
  const kept = clean.slice(0, MAX_CONNECTIONS);
  await db.$transaction([
    db.networkConnection.deleteMany({ where: { userId } }),
    db.networkConnection.createMany({
      data: kept.map((row) => ({ userId, ...row, companyKey: networkKey(row.company) })),
    }),
  ]);
  return { stored: kept.length, withCompany: kept.filter((row) => row.company).length, capped };
}

/**
 * Turn a connection into a contact, linked to the company it matched, so a
 * referral can be asked, logged and thanked. Returns the existing contact when
 * one with that name is already at the company.
 */
export async function contactFromConnection(
  userId: string,
  connectionId: string,
  companyId: string,
): Promise<{ contactId: string; created: boolean }> {
  const [connection, company] = await Promise.all([
    db.networkConnection.findFirst({ where: { id: connectionId, userId } }),
    db.company.findFirst({ where: { id: companyId, userId, archivedAt: null }, select: { id: true } }),
  ]);
  if (!connection) throw new Error("That connection is not on file any more.");
  if (!company) throw new Error(`No company with id ${companyId}.`);
  const existing = await db.contact.findFirst({
    where: {
      userId,
      archivedAt: null,
      name: { equals: connection.name, mode: "insensitive" },
      companies: { some: { companyId } },
    },
    select: { id: true },
  });
  if (existing) return { contactId: existing.id, created: false };
  const created = await createContact(userId, {
    name: connection.name,
    title: connection.title,
    email: connection.email,
    linkedin: connection.linkedin,
    relationship: "LinkedIn connection",
    companyIds: [companyId],
  });
  return { contactId: created.id, created: true };
}
