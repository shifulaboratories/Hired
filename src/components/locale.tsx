"use client";

import { createContext, Fragment, useContext, useEffect, useMemo } from "react";
import { splitSlots, translator, type Locale, type Translate } from "@/lib/i18n";

/**
 * The language the frame speaks, handed down once from the layout. Outside a
 * provider it is English, which is what every screen said before this.
 */
const LocaleContext = createContext<Locale>("en");

export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  // <html lang> belongs to the root layout, which renders before anybody is
  // known; screen readers and hyphenation read it, so it follows here.
  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}

export function useT(): Translate {
  const locale = useContext(LocaleContext);
  return useMemo(() => translator(locale), [locale]);
}

/**
 * A translated sentence with markup in its `{slots}`:
 *
 *   <Rich text={t("today.empty")} slots={{ link: <Link href="/me">{t("today.emptyLink")}</Link> }} />
 *
 * Fill plain values through `t` first; whatever is left in braces is a slot.
 * Works in server components too — it holds no state.
 */
export function Rich({ text, slots }: { text: string; slots: Record<string, React.ReactNode> }) {
  return (
    <>
      {splitSlots(text).map((part, index) =>
        typeof part === "string" ? (
          <Fragment key={index}>{part}</Fragment>
        ) : (
          <Fragment key={index}>{part.slot in slots ? slots[part.slot] : `{${part.slot}}`}</Fragment>
        ),
      )}
    </>
  );
}
