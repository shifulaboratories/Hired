import { de, en, es, fr, type MessageKey, type Messages } from "./i18n/catalog";

/**
 * The languages the app speaks: the frame and every screen's own words —
 * headings, buttons, empty states, hints, errors.
 *
 * Not the content. What a person writes, and the resumes and letters made from
 * it, are in whatever language they wrote; an assistant already speaks theirs.
 * Nor what an MCP tool says: that is read by a model, and English is what the
 * descriptions are tuned in.
 *
 * The strings live in src/lib/i18n/catalog/, one file per area of the app,
 * each holding English and the same keys in es, fr and de. A screen joins by
 * moving its strings into its area's file and calling `t` (useT in a client
 * component, getT on the server). A key missing from a language is a type
 * error; tools/rules.test.mjs checks placeholders, duplicates and unused keys.
 *
 * Plain objects and two functions, not a library: four languages need
 * one-or-other plurals, which Intl.PluralRules already knows, and no ICU
 * syntax or build step — every dependency is something a self-hoster pulls.
 */
export const LOCALES = ["en", "es", "fr", "de"] as const;
export type Locale = (typeof LOCALES)[number];

export const LOCALE_NAMES: Record<Locale, string> = {
  en: "English",
  es: "Español",
  fr: "Français",
  de: "Deutsch",
};

const DICTIONARIES: Record<Locale, Messages> = { en, es, fr, de };

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}

/**
 * Which language to use: the person's choice when they made one, else the
 * first of the browser's languages we speak, else English.
 */
export function resolveLocale(stored: string | null | undefined, acceptLanguage: string | null | undefined): Locale {
  if (stored && isLocale(stored)) return stored;
  for (const part of (acceptLanguage ?? "").split(",")) {
    const tag = part.split(";")[0].trim().toLowerCase().slice(0, 2);
    if (isLocale(tag)) return tag;
  }
  return "en";
}

type Values = Record<string, string | number>;

/**
 * A key whose string comes in a `.one` and an `.other` form. Pass the part
 * before the dot to `t.n`, which picks the form for the count and fills
 * `{count}` with it, formatted for the language:
 *
 *   "today.overdue.one": "{count} overdue task",
 *   "today.overdue.other": "{count} overdue tasks",
 *   t.n("today.overdue", 3)
 */
export type PluralKey = {
  [K in MessageKey]: K extends `${infer Base}.one` ? (`${Base}.other` extends MessageKey ? Base : never) : never;
}[MessageKey];

export type Translate = ((key: MessageKey, values?: Values) => string) & {
  n: (key: PluralKey, count: number, values?: Values) => string;
  locale: Locale;
};

/** The BCP 47 tag to hand Intl and toLocaleString for a language we speak. */
export const INTL_TAG: Record<Locale, string> = { en: "en-US", es: "es", fr: "fr", de: "de" };

export function translator(locale: Locale): Translate {
  const dictionary = DICTIONARIES[locale] ?? en;
  const numbers = new Intl.NumberFormat(INTL_TAG[locale]);
  const plurals = new Intl.PluralRules(INTL_TAG[locale]);
  const fill = (text: string, values?: Values) =>
    values
      ? text.replace(/\{(\w+)\}/g, (whole, name: string) => {
          const value = values[name];
          if (value === undefined) return whole;
          return typeof value === "number" ? numbers.format(value) : value;
        })
      : text;
  const t = ((key: MessageKey, values?: Values) => fill(dictionary[key] ?? en[key] ?? key, values)) as Translate;
  t.n = (key, count, values) => {
    // French says "many" for a million; one-or-other is all a catalog writes.
    const form = plurals.select(count) === "one" ? "one" : "other";
    const full = `${key}.${form}` as MessageKey;
    return fill(dictionary[full] ?? en[full] ?? full, { count, ...values });
  };
  t.locale = locale;
  return t;
}

/**
 * Split a translated sentence at its `{name}` slots so a caller can put
 * markup there — a link, a bold word — without the sentence being cut into
 * pieces that only make sense in English word order. Returns the parts in
 * order: strings for text, and the slot's name wrapped as `{ slot }`.
 */
export function splitSlots(text: string): Array<string | { slot: string }> {
  const parts: Array<string | { slot: string }> = [];
  let last = 0;
  for (const match of text.matchAll(/\{(\w+)\}/g)) {
    if (match.index > last) parts.push(text.slice(last, match.index));
    parts.push({ slot: match[1] });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

export type { MessageKey };
