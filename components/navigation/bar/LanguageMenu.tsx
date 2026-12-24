"use client";

import { useLocale, useTranslations } from "next-intl";
import { Globe } from "lucide-react";

import { usePathname, useRouter } from "@/i18n/navigation";
import { type Locale, locales } from "@/i18n/config";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { PANEL_OFFSET, menuRowStyle } from "./pieces";

/**
 * Le choix de la langue. Elle vit dans l'adresse : en changer, c'est rouvrir la
 * même page dans l'autre langue, filtres et ancre compris. Le routeur retient
 * aussi ce choix dans le cookie que lit `getUserLocale`.
 */
export function LanguageOptions() {
  const t = useTranslations("LocaleSwitcher");
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();

  return (
    <DropdownMenuRadioGroup
      value={locale}
      onValueChange={(next) => {
        router.replace(`${pathname}${window.location.search}${window.location.hash}`, { locale: next as Locale });
      }}
    >
      {locales.map((value) => (
        <DropdownMenuRadioItem key={value} value={value} lang={value} className={menuRowStyle}>
          {t(value)}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
}

/** Le bouton de langue d'un visiteur ; connecté, le choix est dans le menu du compte. */
export function LanguageMenu() {
  const t = useTranslations("LocaleSwitcher");
  const locale = useLocale();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="h-11 hover:bg-primary/10 hover:text-foreground gap-1.5 px-2.5" aria-label={`${t("label")} : ${t(locale)}`}>
          <Globe className="size-[18px]" aria-hidden />
          <span className="uppercase max-sm:hidden">{locale}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={PANEL_OFFSET} className="min-w-40 p-2">
        <LanguageOptions />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
