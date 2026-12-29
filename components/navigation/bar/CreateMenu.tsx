"use client";

import { Fragment } from "react";
import { useTranslations } from "next-intl";
import { Plus } from "lucide-react";

import { QuietLink } from "@/components/navigation/QuietLink";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { CREATE_COLUMNS } from "./entries";
import { PANEL_OFFSET, menuRowStyle } from "./pieces";

/** « + Créer » : tout ce qu'on peut commencer, au même endroit sur toutes les pages. */
export function CreateMenu() {
  const t = useTranslations("Header");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          aria-label={t("nav.create")}
          className="size-11 max-md:bg-transparent max-md:text-foreground max-md:shadow-none max-md:hover:bg-primary/10 xl:w-auto xl:px-4"
        >
          <Plus className="size-5 xl:size-[18px]" aria-hidden />
          <span className="hidden xl:inline">{t("nav.create")}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={PANEL_OFFSET} className="w-60 p-2">
        {CREATE_COLUMNS.map((column, index) => (
          <Fragment key={column.title}>
            {index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuGroup aria-label={t(column.title)}>
              <DropdownMenuLabel className="font-mono text-[11px] font-medium tracking-widest text-muted-foreground uppercase">
                {t(column.title)}
              </DropdownMenuLabel>
              {column.links.map((link) => (
                <DropdownMenuItem asChild key={link.href}>
                  <QuietLink href={link.href} className={menuRowStyle}>
                    <link.icon className="size-[18px]" aria-hidden />
                    {t(link.label)}
                  </QuietLink>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
