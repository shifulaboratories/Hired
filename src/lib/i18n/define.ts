/**
 * The shape of one catalog file in ./catalog/: an area's English strings and
 * the same keys in every other language.
 *
 *   const en = { "today.title": "Today" } as const;
 *   export default { en, es: { … }, fr: { … }, de: { … } } satisfies Catalog<typeof en>;
 *
 * `satisfies` is the missing-key check: a key absent from es, fr or de, or
 * one spelled there that English does not have, is a type error rather than a
 * blank on screen. The file imports nothing at run time, so tools/rules.test.mjs
 * can load every catalog with plain Node and check what types cannot — that
 * the `{placeholders}` match, that no key is claimed by two areas, and that no
 * key sits unused.
 */
export type Catalog<E extends Record<string, string>> = {
  en: E;
  es: { [K in keyof E]: string };
  fr: { [K in keyof E]: string };
  de: { [K in keyof E]: string };
};
