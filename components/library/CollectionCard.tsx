import { useTranslations } from "next-intl";
import { BookMarked, Lock, Users } from "lucide-react";

import { Link } from "@/i18n/navigation";
import type { LibraryCollection } from "@/lib/library/model";

/** Une collection thématique dans une liste : titre, auteur, taille, abonnés. */
export function CollectionCard({
  collection,
  showVisibility = false,
}: {
  collection: LibraryCollection;
  showVisibility?: boolean;
}) {
  const t = useTranslations("Library");
  return (
    <Link
      href={`/library/collections/${collection.id}`}
      className="group flex flex-col gap-2 rounded-xl border bg-card p-4 transition-colors hover:border-primary/50"
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <BookMarked className="size-4 text-primary" />
        <span>{t("collections.items", { count: collection.items.length })}</span>
        {showVisibility ? (
          <span className="ml-auto inline-flex items-center gap-1">
            {collection.visibility === "private" ? <Lock className="size-3" /> : null}
            {t(`visibility.${collection.visibility}`)}
          </span>
        ) : null}
      </div>
      <h3 className="line-clamp-2 font-semibold leading-snug group-hover:text-primary">{collection.title}</h3>
      {collection.description ? (
        <p className="line-clamp-2 text-sm text-muted-foreground">{collection.description}</p>
      ) : null}
      <div className="mt-auto flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-xs text-muted-foreground">
        {collection.owner ? <span className="truncate">{t("collections.by", { name: collection.owner.name })}</span> : null}
        <span className="inline-flex items-center gap-1">
          <Users className="size-3.5" />
          {t("collections.followers", { count: collection.followers })}
        </span>
      </div>
    </Link>
  );
}
