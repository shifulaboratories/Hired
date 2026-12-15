"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { LanguagesIcon } from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { useT } from "@/components/locale";
import { LOCALES, LOCALE_NAMES, type Locale } from "@/lib/i18n";
import { setLanguageAction } from "@/server/actions-platform";

/**
 * The language of the menus. Stored on the profile rather than per device like
 * the theme, because an assistant can set it too (update_profile `language`)
 * and the person who reads Spanish reads it on every device.
 */
export function LanguagePanel({ stored, effective }: { stored: string; effective: Locale }) {
  const t = useT();
  const router = useRouter();
  const [choice, setChoice] = useState(stored);
  const [pending, start] = useTransition();

  const pick = (value: string) =>
    start(async () => {
      const result = await setLanguageAction(value);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setChoice(value);
      router.refresh();
    });

  const options: { value: string; label: string }[] = [
    { value: "", label: `${t("language.browser")} (${LOCALE_NAMES[effective]})` },
    ...LOCALES.map((locale) => ({ value: locale, label: LOCALE_NAMES[locale] })),
  ];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2.5">
          <div className="bg-muted text-muted-foreground flex size-9 items-center justify-center rounded-xl">
            <LanguagesIcon className="size-[18px]" />
          </div>
          <div>
            <CardTitle className="text-[15px]">{t("language.title")}</CardTitle>
            <p className="text-muted-foreground text-sm">{t("language.body")}</p>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <div className="grid grid-cols-1 max-w-2xl gap-2 sm:grid-cols-4">
          {options.map((option) => {
            const active = choice === option.value;
            return (
              <button
                key={option.value || "browser"}
                type="button"
                lang={option.value || undefined}
                disabled={pending}
                onClick={() => pick(option.value)}
                aria-pressed={active}
                className={cn(
                  "rounded-lg border px-3 py-2 text-left text-[13px] font-medium transition-colors",
                  option.value === "" && "sm:col-span-4",
                  active ? "border-primary bg-primary/10 text-foreground" : "text-muted-foreground hover:text-foreground hover:bg-accent",
                )}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
