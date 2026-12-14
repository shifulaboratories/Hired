/**
 * A contact from what people actually have to hand: a LinkedIn profile link,
 * or the signature at the bottom of a recruiter's email.
 *
 * Pure and import-free so the dialog can read the paste as it is typed and
 * tools/rules.test.mjs can pin it. It proposes; the dialog shows every field
 * before anything is saved, because a name read out of a URL slug is a guess
 * ("dana-whitfield-4b2a1" is probably Dana Whitfield, but the person checks).
 * Nothing is fetched: LinkedIn pages are behind a login, and the link itself
 * is the part worth keeping.
 */

export type ParsedContact = {
  name: string;
  title: string;
  company: string;
  email: string;
  phone: string;
  linkedin: string;
  website: string;
};

const EMPTY: ParsedContact = { name: "", title: "", company: "", email: "", phone: "", linkedin: "", website: "" };

const LINKEDIN = /(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/in\/([A-Za-z0-9\-_%]+)\/?[^\s]*/i;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/;
const URL = /\b(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?:\/[^\s]*)?/i;
const SIGN_OFF = /^(best|thanks|thank you|regards|kind regards|best regards|cheers|sincerely|warmly|--+|—)[,!.]?\s*$/i;

function titleCase(word: string) {
  return word ? word[0].toUpperCase() + word.slice(1).toLowerCase() : word;
}

/** "dana-whitfield-4b2a1" → "Dana Whitfield". Trailing ids and digits go. */
export function nameFromLinkedInSlug(slug: string): string {
  const parts = decodeURIComponent(slug)
    .split(/[-_]+/)
    .filter(Boolean)
    // LinkedIn appends a hex-ish id to taken names. Drop anything with a digit.
    .filter((part) => !/\d/.test(part));
  return parts.map(titleCase).join(" ");
}

export function linkedInUrl(slug: string) {
  return `https://www.linkedin.com/in/${slug.replace(/\/+$/, "")}`;
}

/** "Recruiter at Acme", "Recruiter, Acme", "Recruiter | Acme", "Recruiter - Acme". */
function splitTitle(line: string): { title: string; company: string } {
  const at = line.match(/^(.+?)\s+(?:at|@)\s+(.+)$/i);
  if (at) return { title: at[1].trim(), company: at[2].trim() };
  const sep = line.match(/^(.+?)\s*(?:\||,|·|•|\s[-–—]\s)\s*(.+)$/);
  if (sep) return { title: sep[1].trim(), company: sep[2].trim() };
  return { title: line.trim(), company: "" };
}

function looksLikeName(line: string) {
  const words = line.trim().split(/\s+/);
  return (
    words.length >= 2 &&
    words.length <= 4 &&
    words.every((word) => /^[A-Z][A-Za-z'’.-]*$/.test(word)) &&
    !EMAIL.test(line)
  );
}

export function parseContactPaste(text: string): ParsedContact {
  const out: ParsedContact = { ...EMPTY };
  const trimmed = text.trim();
  if (!trimmed) return out;

  const linkedin = trimmed.match(LINKEDIN);
  if (linkedin) {
    out.linkedin = linkedInUrl(linkedin[1]);
    // A bare profile link: the slug is all there is.
    if (trimmed.replace(linkedin[0], "").trim() === "") {
      out.name = nameFromLinkedInSlug(linkedin[1]);
      return out;
    }
  }

  out.email = trimmed.match(EMAIL)?.[0] ?? "";
  const phone = trimmed.match(PHONE)?.[0]?.trim() ?? "";
  // A run of digits that is really a date or a zip code is not worth keeping.
  out.phone = phone.replace(/\D/g, "").length >= 9 ? phone : "";

  // The signature is what follows the sign-off, when there is one.
  let lines = trimmed.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const signOff = lines.findIndex((line) => SIGN_OFF.test(line));
  if (signOff >= 0 && signOff < lines.length - 1) lines = lines.slice(signOff + 1);

  const textual = lines.filter(
    (line) => !EMAIL.test(line) && !LINKEDIN.test(line) && !(PHONE.test(line) && line.replace(/\D/g, "").length >= 9) && !/^(https?:\/\/|www\.)/i.test(line),
  );

  const nameIndex = textual.findIndex(looksLikeName);
  if (nameIndex >= 0) {
    out.name = textual[nameIndex];
    const rest = textual.slice(nameIndex + 1);
    if (rest[0]) {
      const split = splitTitle(rest[0]);
      out.title = split.title;
      out.company = split.company || (rest[1] && !URL.test(rest[1]) ? rest[1] : "");
    }
  } else if (!out.name && out.linkedin) {
    out.name = nameFromLinkedInSlug(linkedin![1]);
  }

  const website = lines.find((line) => /^(https?:\/\/|www\.)/i.test(line) && !LINKEDIN.test(line));
  if (website) out.website = website.startsWith("http") ? website : `https://${website}`;

  return out;
}
