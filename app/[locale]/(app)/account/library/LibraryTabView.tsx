import { getLocale, getTranslations } from "next-intl/server";
import { BookMarked, Library, Plus } from "lucide-react";

import { CollectionCard } from "@/components/library/CollectionCard";
import { ResourceCard } from "@/components/library/ResourceCard";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { listFollowedCollections, listMyCollections } from "@/lib/db/library-collections";
import {
  listFavoriteResources,
  listGroupResources,
  listMyResources,
  quotaState,
} from "@/lib/db/library-resources";
import { formatBytes, quotaFor } from "@/lib/library/model";
import { plansForUserId } from "@/lib/subscriptions/access";
import { cn } from "@/lib/utils";

/**
 * Mon compte › Ressources : ce que j'ai publié (avec l'espace occupé), mes
 * favoris, ce que mes groupes partagent, mes collections et celles que je suis.
 */
export default async function LibraryTabView({ user }: { user: { id: string } }) {
  const t = await getTranslations("Library");
  const locale = await getLocale();
  const plans = await plansForUserId(user.id);
  const [mine, favorites, groups, collections, followed, quota] = await Promise.all([
    listMyResources(user.id),
    listFavoriteResources(user.id),
    listGroupResources(user.id),
    listMyCollections(user.id),
    listFollowedCollections(user.id),
    quotaState(user.id, quotaFor(plans)),
  ]);
  const subscriber = plans.includes("pro") || plans.includes("expert");
  const percent = Math.min(100, Math.round((quota.used / Math.max(1, quota.quota)) * 100));
  const groupShared = groups.filter((resource) => resource.authorId !== user.id);

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-60 flex-1 flex-col gap-1.5">
          <span className="text-sm font-medium">{t("account.quota")}</span>
          <div className="h-2 max-w-md overflow-hidden rounded-full bg-muted">
            <div className={cn("h-full", percent >= 90 ? "bg-destructive" : "bg-primary")} style={{ width: `${percent}%` }} />
          </div>
          <p className="text-xs text-muted-foreground">
            {t("account.quotaOf", { used: formatBytes(quota.used, locale), quota: formatBytes(quota.quota, locale) })}
            {!subscriber ? (
              <>
                {" · "}
                <Link href="/pricing" className="underline">
                  {t("account.upsell")}
                </Link>
              </>
            ) : null}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/library">
              <Library />
              {t("account.open")}
            </Link>
          </Button>
          <Button asChild>
            <Link href="/library/new">
              <Plus />
              {t("publish")}
            </Link>
          </Button>
        </div>
      </div>

      <Block title={t("account.mine")} count={mine.length} empty={t("account.emptyMine")}>
        {mine.map((resource) => (
          <ResourceCard key={resource.id} resource={resource} showVisibility />
        ))}
      </Block>

      <Block title={t("account.collections")} count={collections.length} empty={t("account.emptyCollections")} icon>
        {collections.map((collection) => (
          <CollectionCard key={collection.id} collection={collection} showVisibility />
        ))}
      </Block>

      <Block title={t("account.favorites")} count={favorites.length} empty={t("account.emptyFavorites")}>
        {favorites.map((resource) => (
          <ResourceCard key={resource.id} resource={resource} />
        ))}
      </Block>

      <Block title={t("account.groups")} count={groupShared.length} empty={t("account.emptyGroups")}>
        {groupShared.map((resource) => (
          <ResourceCard key={resource.id} resource={resource} />
        ))}
      </Block>

      <Block title={t("account.followed")} count={followed.length} empty={t("account.emptyFollowed")} icon>
        {followed.map((collection) => (
          <CollectionCard key={collection.id} collection={collection} />
        ))}
      </Block>
    </div>
  );
}

function Block({
  title,
  count,
  empty,
  icon = false,
  children,
}: {
  title: string;
  count: number;
  empty: string;
  icon?: boolean;
  children: React.ReactNode;
}) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="inline-flex items-center gap-2 text-lg font-semibold">
        {icon ? <BookMarked className="size-5 text-primary" /> : null}
        {title}
        <span className="text-sm font-normal text-muted-foreground">{count}</span>
      </h2>
      {count === 0 ? (
        <p className="text-sm text-muted-foreground">{empty}</p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
      )}
    </section>
  );
}
