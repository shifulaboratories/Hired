import { cache } from "react";
import { headers } from "next/headers";
import { getCurrentUser } from "@/lib/auth";
import { chromeProfile } from "@/lib/data/me";
import { resolveLocale, translator, type Locale, type Translate } from "@/lib/i18n";

/**
 * The language of this request, for a server component: the signed-in
 * person's choice, else the browser's, else English — the same answer the
 * app layout hands LocaleProvider. Cached per request, so every server
 * component on a page shares one profile read.
 */
export const getLocale = cache(async (): Promise<Locale> => {
  const [user, requestHeaders] = await Promise.all([getCurrentUser(), headers()]);
  const profile = user ? await chromeProfile(user.id) : null;
  return resolveLocale(profile?.language, requestHeaders.get("accept-language"));
});

/** `t` for a server component. Client components use useT from components/locale. */
export async function getT(): Promise<Translate> {
  return translator(await getLocale());
}
