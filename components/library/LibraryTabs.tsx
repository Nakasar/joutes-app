import { useTranslations } from "next-intl";
import { BookMarked, Layers, Library } from "lucide-react";

import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export type LibraryTab = "decks" | "resources" | "collections";

const TABS: { key: LibraryTab; href: string; icon: typeof Library }[] = [
  { key: "decks", href: "/decks/library", icon: Layers },
  { key: "resources", href: "/library", icon: Library },
  { key: "collections", href: "/library?vue=collections", icon: BookMarked },
];

/**
 * Une seule Librairie, trois rayons : les decks (page historique
 * `/decks/library`), les ressources et les collections. Des liens plutôt que
 * des onglets en état : chaque rayon a son adresse, qu'on envoie et qu'on garde.
 */
export function LibraryTabs({ active }: { active: LibraryTab }) {
  const t = useTranslations("Library.tabs");
  return (
    <nav aria-label={t("label")} className="flex gap-1 border-b">
      {TABS.map(({ key, href, icon: Icon }) => (
        <Link
          key={key}
          href={href}
          aria-current={key === active ? "page" : undefined}
          className={cn(
            "-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm font-medium transition-colors",
            key === active
              ? "border-primary text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground"
          )}
        >
          <Icon className="size-4" />
          {t(key)}
        </Link>
      ))}
    </nav>
  );
}
