/**
 * An iCalendar (RFC 5545) document, written by hand.
 *
 * Small enough not to need a library, and pure so tools/rules.test.mjs can pin
 * the parts calendars are fussy about: CRLF line ends, lines folded at 75
 * octets, and commas, semicolons and backslashes escaped in text.
 */

export type IcsEvent = {
  uid: string;
  start: Date;
  /** All-day events take a date and no time; a calendar shows them as a band. */
  allDay: boolean;
  /** Minutes. Ignored for all-day events. */
  durationMinutes?: number;
  summary: string;
  description?: string;
  url?: string;
};

export function icsEscape(text: string): string {
  return text.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
}

/** Fold a content line at 75 octets, continuation lines starting with a space. */
export function icsFold(line: string): string {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts: string[] = [];
  let current = "";
  let size = 0;
  for (const char of line) {
    const width = new TextEncoder().encode(char).length;
    const limit = parts.length === 0 ? 75 : 74;
    if (size + width > limit) {
      parts.push(current);
      current = "";
      size = 0;
    }
    current += char;
    size += width;
  }
  parts.push(current);
  return parts.join("\r\n ");
}

const stamp = (date: Date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const day = (date: Date) => date.toISOString().slice(0, 10).replace(/-/g, "");

export function buildIcs(name: string, events: IcsEvent[], now = new Date()): string {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Hired//Job search//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${icsEscape(name)}`,
    // A hint, not a promise: most calendars poll on their own schedule anyway.
    "REFRESH-INTERVAL;VALUE=DURATION:PT1H",
    "X-PUBLISHED-TTL:PT1H",
  ];
  for (const event of events) {
    lines.push("BEGIN:VEVENT", `UID:${event.uid}`, `DTSTAMP:${stamp(now)}`);
    if (event.allDay) {
      const next = new Date(event.start.getTime() + 86_400_000);
      lines.push(`DTSTART;VALUE=DATE:${day(event.start)}`, `DTEND;VALUE=DATE:${day(next)}`);
    } else {
      const end = new Date(event.start.getTime() + (event.durationMinutes ?? 60) * 60_000);
      lines.push(`DTSTART:${stamp(event.start)}`, `DTEND:${stamp(end)}`);
    }
    lines.push(`SUMMARY:${icsEscape(event.summary)}`);
    if (event.description) lines.push(`DESCRIPTION:${icsEscape(event.description)}`);
    if (event.url) lines.push(`URL:${event.url}`);
    lines.push("TRANSP:TRANSPARENT", "END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.map(icsFold).join("\r\n") + "\r\n";
}
