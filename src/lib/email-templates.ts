import type { InstanceSettings } from "./settings";

/**
 * Every email this app sends, as words and markup. Pure: no database, no
 * fetch, no settings read — the caller hands in what it knows, and the same
 * input always renders the same message. That is what lets tools/rules.test.mjs
 * pin the parts that matter (the way out of a mail, escaping) and lets the
 * admin preview render any of them without minting anything real.
 *
 * Sending lives in email.ts. This file is the look and the copy.
 */

// ---------------------------------------------------------------------------
// The copy
//
// Every sentence a mail says lives in this one object, written the way
// src/lib/i18n/en.ts is written: a key, an English string, `{name}` for what
// gets filled in. Nothing below spells a sentence of its own. When email joins
// the frame's languages, this object becomes the English dictionary and the
// templates take a translator — no template has to change to get there.
//
// Placeholders are filled with already-escaped HTML in the html parts and raw
// text in the text parts, so a value never needs escaping twice or not at all.
// ---------------------------------------------------------------------------

export const EMAIL_COPY = {
  // Shared chrome
  "chrome.pasteLink": "Or paste this into your browser:",
  "chrome.preferences": "Change what you get",
  "chrome.preferencesText": "Change what you get: {url}",
  "chrome.unsubscribeText": "Stop this one: {url}",
  "chrome.openPosting": "Posting",

  // The three areas, said once to someone new
  "areas.heading": "What's inside",
  "areas.me.name": "Me",
  "areas.me.line": "Everything you've done, kept in one place instead of six resumes.",
  "areas.resumes.name": "Resumes",
  "areas.resumes.line": "Documents built out of that material, one per job you go for.",
  // "Pipeline" was the word the app itself stopped saying: the rail reads
  // Board, and this email is the very first thing a new person reads.
  "areas.board.name": "Board",
  "areas.board.line": "Every job you are going for, as a card you drag along as things happen.",

  // Invitation
  "invite.subject": "{inviter} invited you to {instance}",
  "invite.title": "You've been invited",
  "invite.preview": "Pick a password and {instance} is yours. The link is good for {days} days.",
  "invite.previewPasswordSet":
    "{instance} is yours — you'll need the password {inviter} gave you. The link is good for {days} days.",
  "invite.lead":
    "{inviter} has invited you to join {instance} — a place to keep everything about your career in one spot, build resumes out of it, and track where you've applied.",
  "invite.next": "Pick a password and you're in. It takes about a minute.",
  "invite.nextPasswordSet":
    "{inviter} has already set your password — they'll have sent it to you separately, not in this email. Follow the link, put your name in, and sign in with it.",
  "invite.button": "Accept invitation",
  "invite.footer":
    "This invitation expires in {days} days and nothing happens until you accept it. If you weren't expecting it, ignore this email.",
  "invite.textAccept": "Accept your invitation: {url}",
  "invite.textPasswordSet":
    "{inviter} has already set your password. It is not in this email — they will have sent it to you separately.",
  "invite.textFooter": "The link expires in {days} days. If you weren't expecting it, ignore this email.",

  // Waitlist notice, to the owner
  "waitlist.subject": "{instance}: {who} wants access",
  "waitlist.title": "Someone asked for access",
  "waitlist.lead": "They filled in the form on your site. Nothing has been given to them yet.",
  "waitlist.email": "Email",
  "waitlist.name": "Name",
  "waitlist.context": "Looking for",
  "waitlist.source": "From",
  "waitlist.waitingOne": "1 person is on the list.",
  "waitlist.waitingMany": "{count} people are on the list.",
  "waitlist.button": "Open the waitlist",
  "waitlist.footer": "Invite them from Admin → People → Waiting for access when you're ready.",
  "waitlist.textAsked": "{who} asked for access to {instance}.",
  "waitlist.textInvite": "Invite them: {url}",
  "waitlist.textFooter": "Nobody has been given access yet.",

  // The mails somebody asked for
  "digest.weekly.button": "Open the board",
  "digest.nudge.button": "Open today",
  "digest.wins.button": "Open Me",
  "digest.weekly.name": "the Monday summary",
  "digest.nudge.name": "the due-today nudge",
  "digest.wins.name": "the monthly wins mail",
  "digest.footer": "You asked for this one, and you can stop it whenever you like.",
  "digest.footerNoLinks": "You asked for this one. Settings → Account turns it off.",
  "digest.unsubscribe": "Stop {name}",

  // The page an unsubscribe link opens
  "unsubscribe.title": "Stop {name}?",
  "unsubscribe.lead": "This stops {name} for {email}. Nothing else changes, and you can turn it back on whenever you like.",
  "unsubscribe.button": "Stop it",
  "unsubscribe.doneTitle": "Stopped",
  "unsubscribe.done": "You won't get {name} at {email} again. Settings → Account turns it back on.",
  "unsubscribe.alreadyOff": "{name} is already off for {email}. Settings → Account turns it back on.",
  "unsubscribe.invalidTitle": "This link doesn't work",
  "unsubscribe.invalid":
    "It may have been cut short by your mail app, or this instance has replaced its links since it was sent. Sign in and use Settings → Account instead.",
  "unsubscribe.settings": "Open settings",

  // Test
  "test.subject": "{instance}: email is working",
  "test.title": "Email is working",
  "test.preview": "{instance} can send mail through Resend.",
  "test.lead":
    "If you're reading this, {instance} can send mail through Resend, and this is the address invitations will come from.",
  "test.next": "Nothing else is needed. Invite someone from Admin → People.",
  "test.footer": "Sent from Admin → Configuration → Email on your instance.",
} as const;

export type EmailCopyKey = keyof typeof EMAIL_COPY;

/** One string from the copy, with its `{placeholders}` filled. */
export function say(key: EmailCopyKey, values?: Record<string, string | number>): string {
  const text: string = EMAIL_COPY[key];
  return values
    ? text.replace(/\{(\w+)\}/g, (whole, name: string) =>
        values[name] === undefined ? whole : String(values[name]),
      )
    : text;
}

// ---------------------------------------------------------------------------
// The look
//
// An email is the only surface of this product that cannot read globals.css.
// No custom properties, no stylesheet, no cascade worth trusting — so the
// palette is repeated here as hex, converted once from the oklch tokens, and
// the layout is built the way mail is built rather than the way the app is.
//
// Three rules hold the design together:
//
// 1. TABLES CARRY THE LAYOUT. Outlook on Windows renders through Word, which
//    has no `max-width`, so a centred div becomes a full-bleed one and the
//    whole thing falls apart on the one client a hiring manager is most likely
//    to be reading it in. Table-free was tried and was the thing that broke the
//    client it was meant to protect.
// 2. COLOUR STILL MEANS SOMETHING. Same rule as the interface: near-monochrome
//    surface, type does the hierarchy, and the one blue is the primary action
//    and links. There is no email-only accent.
// 3. NOTHING IS FETCHED. The mark is drawn out of a table cell and three
//    coloured strips rather than loaded as an image, so it survives blocked
//    images, and no font is pulled from Google — the same reason the company
//    logo switch exists, applied to mail.
// ---------------------------------------------------------------------------

/**
 * The tokens from globals.css, converted to hex because mail clients want hex.
 * If a value here drifts from its counterpart in `:root` or `.dark`, the emails
 * stop looking like the app — which is the only reason to touch this block.
 */
const C = {
  page: "#f2f2f4", // --canvas
  card: "#ffffff", // --card
  inset: "#f6f6f8", // --inset, a shade lighter so it reads on white
  ink: "#101214", // --foreground
  muted: "#626569", // --muted-foreground
  faint: "#919499", // --faint
  border: "#e4e5e8", // --border
  primary: "#0c71d1", // --primary
  onPrimary: "#ffffff", // --primary-foreground
} as const;

const D = {
  page: "#0d0e10",
  card: "#18191b",
  inset: "#1f2023",
  ink: "#f4f4f6",
  muted: "#96989d",
  faint: "#75787d",
  border: "#2d2e30",
  primary: "#4ea1f5", // lifted: the light-theme blue disappears on a dark card
  onPrimary: "#0d0e10",
} as const;

/**
 * Inter first for the handful of people who have it installed, then the system
 * stack everyone else lands on. Deliberately not loaded from Google: an email
 * that fetches a font tells a third party the moment it was opened, and this
 * product asks before doing that anywhere else.
 */
const FONT =
  "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

const WIDTH = 552;

/**
 * The dark theme, written twice. Apple Mail, iOS and most phone clients honour
 * the media query. Outlook.com and the Outlook apps ignore it and instead tag
 * the body with `data-ogsc` (text) and `data-ogsb` (backgrounds) when they
 * repaint for dark mode — so the same rules repeated under those attributes
 * are what keep the card from turning into a white slab on a black page
 * there. Gmail rewrites colours itself and reads neither; the surface is grey
 * either way, so what it lands on stays legible.
 */
function darkRules(scope: (selector: string, kind: "text" | "fill") => string | null) {
  const rules: [string, "text" | "fill", string][] = [
    ["html, body, .page", "fill", `background:${D.page} !important;`],
    [".card", "fill", `background:${D.card} !important; border-color:${D.border} !important;`],
    [".inset", "fill", `background:${D.inset} !important; border-color:${D.border} !important;`],
    [".ink, .ink a", "text", `color:${D.ink} !important;`],
    [".muted", "text", `color:${D.muted} !important;`],
    [".faint", "text", `color:${D.faint} !important;`],
    [".rule", "fill", `border-color:${D.border} !important; background:${D.border} !important;`],
    [".link, .link a, .faint a, .ink a.link", "text", `color:${D.primary} !important;`],
    [".btn", "fill", `background:${D.primary} !important;`],
    [".btn a", "text", `color:${D.onPrimary} !important;`],
    [".tile", "fill", `background:${D.ink} !important;`],
    [".cut", "fill", `background:${D.page} !important;`],
    [".dot", "fill", `background:${D.primary} !important;`],
    [".pip", "fill", `background:${D.faint} !important;`],
  ];
  return rules
    .map(([selector, kind, body]) => {
      const scoped = selector
        .split(",")
        .map((part) => scope(part.trim(), kind))
        .filter(Boolean)
        .join(", ");
      return `${scoped} { ${body} }`;
    })
    .join("\n    ");
}

/**
 * The mark, in HTML. Same 64-unit grid as `hired-mark.tsx` — bar height 7,
 * gap 4.5, x 16, widths 13/22.5/32, radius 15 — scaled to a 40px tile and
 * rounded to whole pixels, because half a pixel is a blurry bar in mail.
 *
 * Outlook drops the corner radius and gets a square tile with square bars.
 * That is still the mark; it is not still the mark if it is a broken image
 * icon, which is what an <img> would be for everyone with images off.
 */
function mark() {
  const bar = (w: number, first = false) =>
    `<tr><td style="padding:${first ? 0 : 3}px 0 0 0;line-height:0;font-size:0;">
       <div style="width:${w}px;height:4px;background:${C.card};border-radius:1px;font-size:0;line-height:0;" class="cut">&nbsp;</div>
     </td></tr>`;
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="40" style="width:40px;background:${C.ink};border-radius:9px;" class="tile" bgcolor="${C.ink}">
      <tr><td style="padding:11px 0 11px 10px;" align="left">
        <table role="presentation" cellpadding="0" cellspacing="0" border="0">
          ${bar(8, true)}${bar(14)}${bar(20)}
        </table>
      </td></tr>
    </table>`;
}

/** The hidden line the inbox shows next to the subject. Worth writing by hand. */
function preheader(text: string) {
  return `<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:${C.page};opacity:0;">${escapeHtml(text)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>`;
}

/**
 * The frame every email shares: masthead, one card, footer.
 *
 * `preview` is the inbox line. `footer` is the small print under the card —
 * the sentence that says what happens next, or what to do if this wasn't for
 * you. Both are required because an email without either is the kind of email
 * that gets reported as spam. `footer` is HTML, already escaped.
 */
function shell(input: {
  instanceName: string;
  title: string;
  preview: string;
  body: string;
  footer: string;
}) {
  return `<!doctype html>
<html lang="en" dir="ltr" style="background:${C.page};" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="x-apple-disable-message-reformatting">
<meta name="format-detection" content="telephone=no,date=no,address=no,email=no,url=no">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapeHtml(input.title)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (prefers-color-scheme: dark) {
    ${darkRules((selector) => selector)}
  }
  ${darkRules((selector, kind) =>
    // Outlook tags elements, not the document: html and body have no
    // attribute to hang off, and .page covers the same ground.
    selector === "html" || selector === "body"
      ? null
      : `[data-${kind === "text" ? "ogsc" : "ogsb"}] ${selector}`,
  )}
  @media only screen and (max-width:600px) {
    .pad { padding:24px 20px !important; }
    .outer { padding:20px 10px 32px !important; }
  }
  a { color:${C.primary}; }
</style>
</head>
<body style="margin:0;padding:0;width:100%;background:${C.page};font-family:${FONT};-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;" class="page" bgcolor="${C.page}">
${preheader(input.preview)}
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background:${C.page};" class="page" bgcolor="${C.page}">
<tr><td align="center" class="outer" style="padding:36px 16px 44px;">
<!--[if mso]><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="${WIDTH}" align="center"><tr><td><![endif]-->
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="max-width:${WIDTH}px;margin:0 auto;">

  <!-- masthead -->
  <tr><td style="padding:0 4px 18px;">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0">
      <tr>
        <td valign="middle" width="40">${mark()}</td>
        <td valign="middle" style="padding-left:12px;font-family:${FONT};font-size:16px;font-weight:600;letter-spacing:-0.015em;color:${C.ink};" class="ink">${escapeHtml(input.instanceName)}</td>
      </tr>
    </table>
  </td></tr>

  <!-- card -->
  <tr><td style="background:${C.card};border:1px solid ${C.border};border-radius:14px;" class="card" bgcolor="${C.card}">
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">
      <tr><td class="pad" style="padding:32px;font-family:${FONT};">
        <h1 style="margin:0 0 16px;font-family:${FONT};font-size:21px;line-height:1.3;font-weight:600;letter-spacing:-0.02em;color:${C.ink};" class="ink">${escapeHtml(input.title)}</h1>
        ${input.body}
      </td></tr>
    </table>
  </td></tr>

  <!-- footer -->
  <tr><td style="padding:20px 8px 0;font-family:${FONT};font-size:12px;line-height:1.6;color:${C.faint};" class="faint">
    ${input.footer}
  </td></tr>

</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;
}

// --- Pieces the templates are built from ----------------------------------
// Small enough to read at a glance, which is the point: a template below
// should be its words, not its markup.

/** A paragraph of HTML. `last` drops the bottom margin where something follows it. */
function p(html: string, opts?: { muted?: boolean; last?: boolean }) {
  const color = opts?.muted ? C.muted : C.ink;
  const cls = opts?.muted ? "muted" : "ink";
  return `<p style="margin:0 0 ${opts?.last ? 0 : 14}px;font-family:${FONT};font-size:15px;line-height:1.65;color:${color};" class="${cls}">${html}</p>`;
}

/** A name set in the paragraph's weight-600, the only emphasis mail gets. */
function strong(text: string) {
  return `<strong style="font-weight:600;">${escapeHtml(text)}</strong>`;
}

/** The one primary action. A cell carries the fill so Outlook keeps the padding. */
function button(href: string, label: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0 0;">
      <tr><td align="center" bgcolor="${C.primary}" style="background:${C.primary};border-radius:9px;" class="btn">
        <a href="${escapeAttr(href)}" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:600;line-height:1;color:${C.onPrimary};text-decoration:none;border-radius:9px;">${escapeHtml(label)}</a>
      </td></tr>
    </table>`;
}

/** Every button needs this under it: half of mail clients eat the button. */
function fallbackLink(href: string) {
  return `<p style="margin:20px 0 0;font-family:${FONT};font-size:12.5px;line-height:1.6;color:${C.faint};" class="faint">
      ${escapeHtml(say("chrome.pasteLink"))}<br>
      <a href="${escapeAttr(href)}" style="color:${C.primary};word-break:break-all;text-decoration:none;" class="link">${escapeHtml(href)}</a>
    </p>`;
}

/** A link in the small print. Underlined: it sits in grey text, so colour alone is not enough. */
function footLink(href: string, label: string) {
  return `<a href="${escapeAttr(href)}" style="color:${C.muted};text-decoration:underline;" class="link">${escapeHtml(label)}</a>`;
}

/** A recessed block of label/value pairs — the app's inset surface, in mail. */
function facts(rows: [string, string][]) {
  const cells = rows
    .map(
      ([label, value], i) =>
        `<tr><td style="padding:${i === 0 ? 0 : 14}px 0 0;font-family:${FONT};">
           <div style="font-size:11.5px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${C.faint};" class="faint">${escapeHtml(label)}</div>
           <div style="margin-top:3px;font-size:15px;line-height:1.5;color:${C.ink};word-break:break-word;" class="ink">${escapeHtml(value)}</div>
         </td></tr>`,
    )
    .join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:2px 0 18px;background:${C.inset};border:1px solid ${C.border};border-radius:11px;" class="inset" bgcolor="${C.inset}">
      <tr><td style="padding:18px 20px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%">${cells}</table></td></tr>
    </table>`;
}

/** A small heading inside the card. Never an <h2>: the h1 is the only title. */
function eyebrow(text: string) {
  return `<div style="margin:0 0 12px;font-family:${FONT};font-size:11.5px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;color:${C.faint};" class="faint">${escapeHtml(text)}</div>`;
}

/** A hairline. Border on a cell, because a 1px div collapses in Outlook. */
function rule() {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:26px 0;"><tr><td style="height:1px;line-height:1px;font-size:0;background:${C.border};" class="rule">&nbsp;</td></tr></table>`;
}

/** A dot and a line: the list item every list here uses. Not a <ul>, which Outlook indents its own way. */
function item(html: string, opts?: { first?: boolean; accent?: boolean }) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="margin:${opts?.first ? 0 : 10}px 0 0;"><tr>
       <td width="6" valign="top" style="padding:9px 0 0;line-height:0;font-size:0;"><div style="width:5px;height:5px;border-radius:3px;background:${opts?.accent ? C.primary : C.faint};font-size:0;line-height:0;" class="${opts?.accent ? "dot" : "pip"}">&nbsp;</div></td>
       <td style="padding-left:11px;font-family:${FONT};font-size:14.5px;line-height:1.6;color:${opts?.accent ? C.muted : C.ink};word-break:break-word;" class="${opts?.accent ? "muted" : "ink"}">${html}</td>
     </tr></table>`;
}

/** What the product is, in three lines. The three areas, in their own words. */
function areas() {
  const rows = [
    [say("areas.me.name"), say("areas.me.line")],
    [say("areas.resumes.name"), say("areas.resumes.line")],
    [say("areas.board.name"), say("areas.board.line")],
  ];
  return rows
    .map(([name, line], i) =>
      item(
        `<strong style="color:${C.ink};font-weight:600;" class="ink">${escapeHtml(name)}</strong> — ${escapeHtml(line)}`,
        { first: i === 0, accent: true },
      ),
    )
    .join("");
}

/**
 * A digest line, with any address on the end of it turned into a short link.
 *
 * The digest content is plain text by contract — the same lines go to push and
 * to the text part — and a feed match ends with the posting's URL. Printed
 * whole, that is a hundred characters of query string in the middle of a list
 * on a phone; as a link labelled "Posting" it is one word you can tap.
 */
export function digestLine(line: string): { text: string; url: string | null } {
  const match = /\s(https?:\/\/\S+)$/.exec(line);
  if (!match) return { text: line, url: null };
  return { text: line.slice(0, match.index).trim(), url: match[1] };
}

function bullets(lines: string[]) {
  return lines
    .map((line, i) => {
      const { text, url } = digestLine(line);
      const link = url
        ? ` <a href="${escapeAttr(url)}" style="color:${C.primary};text-decoration:none;white-space:nowrap;" class="link">${escapeHtml(say("chrome.openPosting"))}&nbsp;&rarr;</a>`
        : "";
      return item(`${escapeHtml(text)}${link}`, { first: i === 0 });
    })
    .join("");
}

// ---------------------------------------------------------------------------
// The templates
// ---------------------------------------------------------------------------

export type RenderedEmail = {
  subject: string;
  html: string;
  text: string;
  /**
   * Extra mail headers. Only the digests set any: List-Unsubscribe and its
   * one-click partner, which is what puts an "Unsubscribe" button next to the
   * sender in Gmail and Apple Mail, and which Gmail and Yahoo require of
   * anything that looks like a recurring mail.
   */
  headers?: Record<string, string>;
};

export function inviteEmail(input: {
  instanceName: string;
  inviterName: string;
  acceptUrl: string;
  expiresInDays: number;
  /**
   * Whether the inviter set the password. The password itself is deliberately
   * not a parameter: sending a link and the credential it opens in one message
   * makes the message the whole account, and this one is going to an address
   * nobody has proven yet. All the email does is stop the invitee expecting
   * the accept page to ask them for a password when it will not.
   */
  passwordSet?: boolean;
}): RenderedEmail {
  const raw = { inviter: input.inviterName, instance: input.instanceName, days: input.expiresInDays };
  const html = { inviter: strong(input.inviterName), instance: strong(input.instanceName), days: input.expiresInDays };
  const plain = {
    inviter: escapeHtml(input.inviterName),
    instance: escapeHtml(input.instanceName),
    days: input.expiresInDays,
  };

  return {
    subject: say("invite.subject", raw),
    html: shell({
      instanceName: input.instanceName,
      title: say("invite.title"),
      preview: say(input.passwordSet ? "invite.previewPasswordSet" : "invite.preview", raw),
      body: `${p(say("invite.lead", html))}
    ${p(say(input.passwordSet ? "invite.nextPasswordSet" : "invite.next", plain), { muted: true, last: true })}
    ${button(input.acceptUrl, say("invite.button"))}
    ${fallbackLink(input.acceptUrl)}
    ${rule()}
    ${eyebrow(say("areas.heading"))}
    ${areas()}`,
      footer: escapeHtml(say("invite.footer", raw)),
    }),
    text: [
      say("invite.lead", raw),
      "",
      say("invite.textAccept", { url: input.acceptUrl }),
      ...(input.passwordSet ? ["", say("invite.textPasswordSet", raw)] : []),
      "",
      say("invite.textFooter", raw),
    ].join("\n"),
  };
}

/**
 * The one email that goes to the instance owner rather than to a user: someone
 * asked for access from the marketing site. It exists so the owner doesn't have
 * to poll an admin screen to find out that a stranger is waiting.
 */
export function waitlistNoticeEmail(input: {
  instanceName: string;
  email: string;
  name: string;
  context: string;
  source: string;
  total: number;
  adminUrl: string;
}): RenderedEmail {
  const who = input.name ? `${input.name} (${input.email})` : input.email;

  const rows = [
    [say("waitlist.email"), input.email],
    input.name ? [say("waitlist.name"), input.name] : null,
    input.context ? [say("waitlist.context"), input.context] : null,
    input.source ? [say("waitlist.source"), input.source] : null,
  ].filter(Boolean) as [string, string][];

  const waiting =
    input.total === 1 ? say("waitlist.waitingOne") : say("waitlist.waitingMany", { count: input.total });

  return {
    subject: say("waitlist.subject", { instance: input.instanceName, who }),
    html: shell({
      instanceName: input.instanceName,
      title: say("waitlist.title"),
      preview: `${who} — ${waiting}`,
      body: `${p(escapeHtml(say("waitlist.lead")), { muted: true })}
    ${facts(rows)}
    ${p(escapeHtml(waiting), { muted: true, last: true })}
    ${input.adminUrl ? button(input.adminUrl, say("waitlist.button")) : ""}`,
      footer: escapeHtml(say("waitlist.footer")),
    }),
    text: [
      say("waitlist.textAsked", { who, instance: input.instanceName }),
      "",
      ...rows.map(([label, value]) => `${label}: ${value}`),
      "",
      waiting,
      ...(input.adminUrl ? ["", say("waitlist.textInvite", { url: input.adminUrl })] : []),
      "",
      say("waitlist.textFooter"),
    ].join("\n"),
  };
}

export type DigestEmailKind = "weekly" | "nudge" | "wins";

export type DigestEmailInput = {
  instanceName: string;
  name: string;
  content: { subject: string; intro: string; sections: { heading: string; lines: string[] }[] };
  appUrl: string;
  /**
   * The ways out, as full addresses. `unsubscribe` is the page a signed link
   * opens to stop this one kind without signing in (email-links.ts);
   * `oneClick` is the same token at the address a mail client POSTs to for
   * List-Unsubscribe; `preferences` is the settings screen. Both optional only because an instance with no
   * public URL cannot make either — and then the footer says where the switch
   * is in words instead.
   */
  links?: { unsubscribe?: string; oneClick?: string; preferences?: string };
};

/**
 * The three messages somebody asked for: a weekly summary, a due-today nudge,
 * and the monthly wins mail. One layout, three buttons, because the difference
 * between them is what is in the sections rather than how it is laid out — and
 * three near-identical templates is three places to fix a rendering bug.
 *
 * Every one of them says how to stop, twice: in the footer, and in the
 * List-Unsubscribe header the mail client turns into its own button.
 */
export function digestEmail(input: DigestEmailInput): RenderedEmail {
  return digestShell(input, "weekly", "/applications");
}

export function nudgeEmail(input: DigestEmailInput): RenderedEmail {
  return digestShell(input, "nudge", "/");
}

/**
 * The monthly one, and the only mail here addressed to somebody who is NOT
 * searching. It points at Me rather than at the board, because the ask is to
 * write one sentence down rather than to go and look at anything.
 */
export function winsEmail(input: DigestEmailInput): RenderedEmail {
  return digestShell(input, "wins", "/me");
}

function digestShell(input: DigestEmailInput, kind: DigestEmailKind, path: string): RenderedEmail {
  const first = input.name.trim().split(/\s+/)[0] ?? "";
  const href = input.appUrl ? `${input.appUrl}${path}` : "";
  const cta = say(`digest.${kind}.button`);
  const unsubscribe = input.links?.unsubscribe ?? "";
  const preferences = input.links?.preferences ?? "";
  const stopLabel = say("digest.unsubscribe", { name: say(`digest.${kind}.name`) });

  const sections = input.content.sections
    .filter((section) => section.lines.length > 0)
    .map((section) => `${eyebrow(section.heading)}${bullets(section.lines)}`)
    .join(rule());

  const footLinks = [
    preferences ? footLink(preferences, say("chrome.preferences")) : "",
    unsubscribe ? footLink(unsubscribe, stopLabel) : "",
  ].filter(Boolean);
  const footer = footLinks.length
    ? `${escapeHtml(say("digest.footer"))}<br>${footLinks.join("&nbsp;&nbsp;&middot;&nbsp;&nbsp;")}`
    : escapeHtml(say("digest.footerNoLinks"));

  const oneClick = input.links?.oneClick ?? "";
  const headers: Record<string, string> = {};
  if (oneClick) {
    // RFC 8058: the address takes a POST with "List-Unsubscribe=One-Click"
    // and does it, no page, no sign-in. The footer link goes to a page that
    // asks first instead, because link scanners follow every GET in a mail.
    headers["List-Unsubscribe"] = `<${oneClick}>`;
    headers["List-Unsubscribe-Post"] = "List-Unsubscribe=One-Click";
  }

  return {
    subject: input.content.subject,
    html: shell({
      instanceName: input.instanceName,
      title: input.content.subject,
      preview: input.content.intro,
      body: `${p(first ? `${escapeHtml(first)} — ${escapeHtml(input.content.intro)}` : escapeHtml(input.content.intro))}
      ${sections ? rule() + sections : ""}
      ${href ? button(href, cta) : ""}`,
      footer,
    }),
    text: [
      first ? `${first} — ${input.content.intro}` : input.content.intro,
      "",
      ...input.content.sections.flatMap((section) =>
        section.lines.length === 0
          ? []
          : [section.heading.toUpperCase(), ...section.lines.map((line) => `  - ${line}`), ""],
      ),
      ...(href ? [`${cta}: ${href}`, ""] : []),
      "--",
      footLinks.length ? say("digest.footer") : say("digest.footerNoLinks"),
      ...(preferences ? [say("chrome.preferencesText", { url: preferences })] : []),
      ...(unsubscribe ? [say("chrome.unsubscribeText", { url: unsubscribe })] : []),
    ].join("\n"),
    ...(oneClick ? { headers } : {}),
  };
}

export function testEmail(instanceName: string): RenderedEmail {
  return {
    subject: say("test.subject", { instance: instanceName }),
    html: shell({
      instanceName,
      title: say("test.title"),
      preview: say("test.preview", { instance: instanceName }),
      body: `${p(say("test.lead", { instance: strong(instanceName) }))}
      ${p(escapeHtml(say("test.next")), { muted: true, last: true })}`,
      footer: escapeHtml(say("test.footer")),
    }),
    text: [say("test.title"), "", say("test.lead", { instance: instanceName }), "", say("test.footer")].join("\n"),
  };
}

// ---------------------------------------------------------------------------
// Previewing them
//
// Every one of these is designed, and a design you cannot look at is a design
// nobody checks. Two ways in, both admin-only: `admin_send_test_email` (and
// Send test in Admin → Configuration → Email) sends one to a real inbox, and
// /api/email-preview/<key> renders one in the browser, HTML or text. Both fill
// it with obvious placeholder material, so the invite can be proofread without
// minting a real invitation — the token in a real invite is a credential, and
// "let me see how it looks" is not a reason to hand one out. The sample
// unsubscribe link is the same: a shape, not a token.
// ---------------------------------------------------------------------------

export type EmailTemplateKey = "test" | "invite" | "waitlist" | "digest" | "nudge" | "wins";

type PreviewSettings = Pick<InstanceSettings, "instanceName" | "publicUrl">;

function sampleBase(settings: PreviewSettings) {
  return (settings.publicUrl || "https://example.com").replace(/\/$/, "");
}

function sampleLinks(settings: PreviewSettings) {
  const base = sampleBase(settings);
  return {
    preferences: `${base}/settings?tab=account`,
    unsubscribe: `${base}/unsubscribe/sample-preview-link`,
    oneClick: `${base}/api/unsubscribe/sample-preview-link`,
  };
}

/**
 * Marked as a sample, and with no List-Unsubscribe header: the mail client
 * would put its own Unsubscribe button on the test message, pointing at a
 * link that is a shape rather than a token.
 */
function sample(rendered: RenderedEmail): RenderedEmail {
  return { subject: `[Sample] ${rendered.subject}`, html: rendered.html, text: rendered.text };
}

export const EMAIL_TEMPLATES: {
  key: EmailTemplateKey;
  label: string;
  render: (settings: PreviewSettings) => RenderedEmail;
}[] = [
  {
    key: "test",
    label: "Test — email is working",
    render: (settings) => testEmail(settings.instanceName),
  },
  {
    key: "invite",
    label: "Sample invitation",
    render: (settings) =>
      sample(
        inviteEmail({
          instanceName: settings.instanceName,
          inviterName: "A sample inviter",
          // Deliberately not a real token: this link goes nowhere on purpose.
          acceptUrl: `${sampleBase(settings)}/invite/sample-preview-link`,
          expiresInDays: 14,
        }),
      ),
  },
  {
    key: "waitlist",
    label: "Sample waitlist notice",
    render: (settings) =>
      sample(
        waitlistNoticeEmail({
          instanceName: settings.instanceName,
          email: "sample@example.com",
          name: "A sample person",
          context: "Looking for a senior backend role",
          source: "hired.tools",
          total: 1,
          adminUrl: `${sampleBase(settings)}/settings/admin`,
        }),
      ),
  },
  {
    key: "digest",
    label: "Sample weekly summary",
    render: (settings) =>
      sample(
        digestEmail({
          instanceName: settings.instanceName,
          name: "Sam Sample",
          appUrl: sampleBase(settings),
          links: sampleLinks(settings),
          content: {
            subject: "Your week — 9 live applications, 3 things coming up",
            intro: "Six things happened.",
            sections: [
              {
                heading: "Where it stands",
                lines: ["9 applications still live", "2 interviews in play", "4 applications sent this week"],
              },
              {
                heading: "This week",
                lines: ["2026-03-16 — Follow up with Northwind", "2026-03-18 — Interview · Acme"],
              },
              {
                heading: "Gone quiet",
                lines: ["Initech — Staff Engineer, 21 days since anything happened (Applied)"],
              },
              {
                heading: "New matches",
                lines: [
                  "Senior Product Manager at Globex (Remote), up to $190k. Fit 82/100. https://example.com/jobs/globex-senior-pm?utm_source=feed&ref=sample",
                ],
              },
            ],
          },
        }),
      ),
  },
  {
    key: "nudge",
    label: "Sample due-today nudge",
    render: (settings) =>
      sample(
        nudgeEmail({
          instanceName: settings.instanceName,
          name: "Sam Sample",
          appUrl: sampleBase(settings),
          links: sampleLinks(settings),
          content: {
            subject: "3 things today, 1 already late",
            intro: "An offer needs an answer. That one first.",
            sections: [
              { heading: "Answer by today", lines: ["Answer Northwind — Staff Engineer"] },
              { heading: "Chase", lines: ["Acme — Product Manager (overdue)"] },
              { heading: "Tasks", lines: ["Send the take-home"] },
            ],
          },
        }),
      ),
  },
  {
    key: "wins",
    label: "Sample monthly wins mail",
    render: (settings) =>
      sample(
        winsEmail({
          instanceName: settings.instanceName,
          name: "Sam Sample",
          appUrl: sampleBase(settings),
          links: sampleLinks(settings),
          content: {
            subject: "One thing that went well this month",
            intro:
              "It is the end of March. Name one thing that went well at Northwind — a project that shipped, a number that moved, something somebody thanked you for — and it goes into Staff Engineer while you still remember the detail.",
            sections: [
              {
                heading: "Why this matters more than it looks",
                lines: [
                  "The next search starts from what is written down, and nobody can reconstruct two years of work from memory.",
                  "Reply to this, or tell your assistant: log a win.",
                ],
              },
            ],
          },
        }),
      ),
  },
];

/** Falls back to the test email, so a bad key sends something rather than nothing. */
export function renderEmailTemplate(key: string | undefined, settings: PreviewSettings): RenderedEmail {
  const found = EMAIL_TEMPLATES.find((t) => t.key === key);
  return (found ?? EMAIL_TEMPLATES[0]).render(settings);
}

export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** URLs land in href, where a stray quote would end the attribute. */
function escapeAttr(value: string) {
  return escapeHtml(value).replace(/'/g, "&#39;");
}
