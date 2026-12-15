import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The link at the bottom of a digest that stops it without signing in.
 *
 * Gmail and Yahoo require one of anything that looks like a recurring mail,
 * and a person reading on their phone, signed out, should not have to find a
 * password to stop a mail they asked for. So the link carries its own proof:
 * who, which mail, and an HMAC over both under a secret only this instance
 * holds (the `email_link_secret` Setting, minted the first time a digest goes
 * out).
 *
 * What it can do is deliberately tiny. A token names one account and one kind
 * of mail, and the only thing it can ever do is switch that one mail OFF —
 * never on, never read anything, never sign anyone in. A leaked one lets a
 * stranger stop somebody's Monday summary, which they can turn back on in one
 * click; that is the whole blast radius, and why it does not expire. Rotating
 * the secret (deleting the Setting) kills every link already sent.
 *
 * Pure: the caller passes the secret, so tools/rules.test.mjs can pin it.
 */

export const UNSUBSCRIBE_KINDS = ["weekly", "nudge", "wins"] as const;
export type UnsubscribeKind = (typeof UNSUBSCRIBE_KINDS)[number];

function signature(secret: string, userId: string, kind: UnsubscribeKind) {
  // The purpose is in the signed string so this secret can never be talked
  // into vouching for anything else that might one day sign with it.
  return createHmac("sha256", secret)
    .update(`unsubscribe:${userId}:${kind}`)
    .digest("base64url")
    .slice(0, 32);
}

export function unsubscribeToken(secret: string, userId: string, kind: UnsubscribeKind): string {
  if (!secret) throw new Error("No link secret.");
  return `${Buffer.from(userId).toString("base64url")}.${kind}.${signature(secret, userId, kind)}`;
}

/** Who and which mail, or null for anything that was not signed here. */
export function readUnsubscribeToken(
  secret: string,
  token: string,
): { userId: string; kind: UnsubscribeKind } | null {
  if (!secret || typeof token !== "string" || token.length > 300) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [encoded, kind, given] = parts;
  if (!(UNSUBSCRIBE_KINDS as readonly string[]).includes(kind)) return null;
  const userId = Buffer.from(encoded, "base64url").toString("utf8");
  if (!userId || !/^[\w-]+$/.test(userId)) return null;
  const expected = signature(secret, userId, kind as UnsubscribeKind);
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return { userId, kind: kind as UnsubscribeKind };
}
