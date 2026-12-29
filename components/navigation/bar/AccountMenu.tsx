"use client";

import { useLocale, useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { Globe, LogOut, Moon, Shield, Trophy, User } from "lucide-react";

import { QuietLink } from "@/components/navigation/QuietLink";
import { signOut, type useSession } from "@/lib/auth-client";
import { UserBadges } from "@/components/UserBadges";
import { ProfileAvatar } from "@/components/users/ProfileAvatar.tsx";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { LanguageOptions } from "./LanguageMenu";
import { PANEL_OFFSET, menuRowStyle } from "./pieces";

type SessionUser = NonNullable<ReturnType<typeof useSession>["data"]>["user"];

/** Sur téléphone, le sous-menu mord sur le menu : côte à côte, ils sortiraient de l'écran. */
const submenuStyle = "p-2 max-sm:translate-x-12";

const THEMES = ["light", "dark", "system"] as const;

export function AccountMenu({ user }: { user: SessionUser }) {
  const t = useTranslations("Header");
  const tLocale = useTranslations("LocaleSwitcher");
  const locale = useLocale();
  const { theme = "system", setTheme } = useTheme();
  const name = user.name || user.email;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="size-11 rounded-full p-0" aria-label={t("menu.myAccount")}>
          <ProfileAvatar src={user.avatar} name={name} plan={user.badges.plan} size={32} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={PANEL_OFFSET} className="w-72 p-2 max-sm:w-60">
        <DropdownMenuLabel className="flex items-center gap-3 font-normal">
          <ProfileAvatar src={user.avatar} name={name} plan={user.badges.plan} size={40} />
          <div className="min-w-0">
            <p className="truncate font-semibold">{name}</p>
            <UserBadges badges={user.badges} interactive={false} />
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <QuietLink href="/account" className={menuRowStyle}>
            <User className="size-[18px]" aria-hidden />
            {t("menu.Mon Profil")}
          </QuietLink>
        </DropdownMenuItem>
        <DropdownMenuItem asChild>
          <QuietLink href="/account/achievements" className={menuRowStyle}>
            <Trophy className="size-[18px]" aria-hidden />
            {t("menu.Succès")}
          </QuietLink>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className={cn(menuRowStyle, "[&>svg:last-child]:ml-0")}>
            <Globe className="size-[18px] text-muted-foreground" aria-hidden />
            {tLocale("label")}
            <span className="ml-auto text-muted-foreground">{tLocale(locale)}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className={submenuStyle}>
            <LanguageOptions />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className={cn(menuRowStyle, "[&>svg:last-child]:ml-0")}>
            <Moon className="size-[18px] text-muted-foreground" aria-hidden />
            {t("nav.theme")}
            <span className="ml-auto text-muted-foreground">{t(`nav.themes.${theme}`)}</span>
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className={submenuStyle}>
            <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
              {THEMES.map((value) => (
                <DropdownMenuRadioItem key={value} value={value} className={menuRowStyle}>
                  {t(`nav.themes.${value}`)}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        {user.isAdmin && (
          <DropdownMenuItem asChild>
            <QuietLink href="/admin" className={menuRowStyle}>
              <Shield className="size-[18px]" aria-hidden />
              {t("menu.Administration")}
            </QuietLink>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => void signOut()} className={menuRowStyle}>
          <LogOut className="size-[18px]" aria-hidden />
          {t("menu.Déconnexion")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
