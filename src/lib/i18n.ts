import { de } from "./i18n/de";
import { en, type MessageKey, type Messages } from "./i18n/en";
import { es } from "./i18n/es";
import { fr } from "./i18n/fr";

/**
 * The languages the app's frame speaks: menus, buttons, settings, sign-in.
 *
 * Deliberately the frame and not the content. What a person writes, and the
 * resumes and letters made from it, are in whatever language they wrote; an
 * assistant already speaks theirs. What this covers is the part a person who
 * reads Spanish better than English could not otherwise find their way round.
 * A screen joins by moving its strings into en.ts and calling `t` — the other
 * three dictionaries are typed against English, so a key left untranslated
 * fails the typecheck instead of showing a blank.
 *
 * Plain objects and one function, not a library: four languages and a few
 * dozen strings do not need plural rules, ICU syntax or a build step, and
 * every dependency is something a self-hoster pulls.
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

export type Translate = (key: MessageKey, values?: Record<string, string>) => string;

export function translator(locale: Locale): Translate {
  const dictionary = DICTIONARIES[locale] ?? en;
  return (key, values) => {
    const text = dictionary[key] ?? en[key];
    return values ? text.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole) : text;
  };
}

export type { MessageKey };
