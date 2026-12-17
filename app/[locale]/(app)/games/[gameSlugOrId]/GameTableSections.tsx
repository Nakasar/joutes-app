import { ObjectId } from "mongodb";
import { getLocale, getTranslations } from "next-intl/server";
import { BookOpen, LayoutTemplate, LibraryBig, Plus, ScrollText, UserRound } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Portrait } from "@/components/characters/CreateCharacterDialog";
import { ResourceCard } from "@/components/library/ResourceCard";
import { KIND_ICONS } from "@/components/library/kind-icons";
import { listMyCharacters, listPregens } from "@/lib/db/characters";
import { listCampaignsForUser } from "@/lib/db/campaigns";
import { campaignHref } from "@/lib/campaigns/table";
import { listGameTemplates } from "@/lib/db/sheet-templates";
import { searchResources } from "@/lib/db/library-resources";
import { getUserTrackings } from "@/lib/db/product-tracking";
import { RESOURCE_KINDS } from "@/lib/library/model";
import { TRACKING_STATUSES, type TrackingStatus } from "@/lib/products/tracking";
import type { Game } from "@/lib/types/Game";
import { wizardForGame } from "@/lib/sheets/wizards";

/**
 * Les sections « jeu de rôle » de la fiche d'un jeu : ma table, les fiches de
 * personnage et la librairie du jeu.
 *
 * Chacune suit le fanion que l'admin coche sur le jeu (`characters`,
 * `campaigns`, `library`, `products`), jamais son type : un jeu de figurines
 * peut ouvrir sa librairie sans avoir de fiches de personnage.
 */

const sectionTitle = "text-3xl font-bold text-white";
const card = "rounded-xl border border-white/10 bg-white/5 p-5 backdrop-blur-sm";

function gamePath(game: Game) {
  return game.slug ?? game.id;
}

/** Ma table : mes personnages, mes campagnes et mon suivi de la gamme, pour ce jeu. */
export async function GameMyTable({ game, userId }: { game: Game; userId: string | null }) {
  const f = game.features ?? {};
  if (!f.characters && !f.campaigns) return null;
  const tc = await getTranslations("Campaigns");
  const t = await getTranslations("Games.detail");
  const path = gamePath(game);

  if (!userId) {
    return (
      <section className={`${card} flex flex-col gap-6 p-8 md:flex-row md:items-center`}>
        <div className="flex-1 space-y-2">
          <h2 className="text-2xl font-bold text-white">{t("visitorTable.title", { game: game.name })}</h2>
          <p className="text-gray-300">{t("visitorTable.text")}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          {f.characters && (
            <Button asChild size="lg">
              <Link href={`/login?redirect=${encodeURIComponent(`/games/${path}/characters?new=1`)}`}>{t("visitorTable.cta")}</Link>
            </Button>
          )}
          <Button asChild size="lg" variant="outline">
            <Link href="/login">{t("visitorTable.login")}</Link>
          </Button>
        </div>
      </section>
    );
  }

  const locale = await getLocale();
  const [characters, campaigns, trackings] = await Promise.all([
    f.characters ? listMyCharacters(userId, { locale }) : Promise.resolve([]),
    f.campaigns ? listCampaignsForUser(userId) : Promise.resolve([]),
    f.products && ObjectId.isValid(game.id) ? getUserTrackings(userId, new ObjectId(game.id)) : Promise.resolve([]),
  ]);
  const mine = characters.filter((character) => character.gameId === game.id).slice(0, 3);
  const ours = campaigns.filter((campaign) => campaign.gameId === game.id).slice(0, 2);
  const counts = new Map<TrackingStatus, number>();
  for (const tracking of trackings) {
    if (tracking.status) counts.set(tracking.status, (counts.get(tracking.status) ?? 0) + 1);
  }

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={sectionTitle}>{t("myTable.title")}</h2>
        <p className="text-sm text-gray-400">{t("myTable.subtitle")}</p>
      </div>
      <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
        {f.characters && (
          <div className={`${card} flex flex-col gap-3`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-semibold text-white">
                <UserRound className="size-4 text-primary" aria-hidden /> {t("myTable.characters")}
              </h3>
              <Link href={`/games/${path}/characters`} className="text-sm text-primary hover:underline">
                {t("myTable.seeAll")}
              </Link>
            </div>
            {mine.length === 0 ? (
              <p className="text-sm text-gray-400">{t("myTable.noCharacters")}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {mine.map((character) => (
                  <li key={character.id}>
                    <Link
                      href={`/characters/${character.id}`}
                      className="flex items-center gap-3 rounded-lg border border-white/10 bg-black/30 p-2.5 hover:border-primary/50"
                    >
                      <Portrait src={character.portrait} name={character.name} size="sm" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium text-white">{character.name}</span>
                        <span className="block truncate text-xs text-gray-400">
                          {[character.subtitle, character.campaignName].filter(Boolean).join(" · ")}
                        </span>
                        {character.gauge?.max ? (
                          <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-white/10">
                            <span
                              className="block h-full rounded-full bg-rose-400"
                              style={{ width: `${Math.max(0, Math.min(100, (character.gauge.current / character.gauge.max) * 100))}%` }}
                            />
                          </span>
                        ) : null}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link href={`/games/${path}/characters?new=1`} className="mt-auto inline-flex items-center gap-1 text-sm text-primary hover:underline">
              <Plus className="size-4" aria-hidden /> {t("myTable.newCharacter")}
            </Link>
          </div>
        )}

        {f.campaigns && (
          <div className={`${card} flex flex-col gap-3`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-semibold text-white">
                <ScrollText className="size-4 text-primary" aria-hidden /> {t("myTable.campaigns")}
              </h3>
              <Link href={`/games/${path}/campaigns`} className="text-sm text-primary hover:underline">
                {t("myTable.seeAll")}
              </Link>
            </div>
            {ours.length === 0 ? (
              <p className="text-sm text-gray-400">{t("myTable.noCampaigns")}</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {ours.map((campaign) => (
                  <li key={campaign.id}>
                    <Link
                      href={campaignHref(campaign)}
                      className="flex flex-col gap-1 rounded-lg border border-white/10 bg-black/30 p-3 hover:border-primary/50"
                    >
                      <span className="font-medium text-white">{campaign.name}</span>
                      <span className="text-xs text-gray-400">
                        {[campaign.playGroupName || tc("friends"), campaign.gmName ? t("myTable.gm", { name: campaign.gmName }) : null].filter(Boolean).join(" · ")}
                      </span>
                      <span className="self-start rounded-full bg-primary/15 px-2 py-0.5 text-xs text-primary">
                        {t("myTable.sessions", { count: campaign.sessionCount })}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Link href={`/games/${path}/campaigns`} className="mt-auto text-sm text-gray-300 hover:text-white">
              {t("myTable.startCampaign")}
            </Link>
          </div>
        )}

        {f.products && (
          <div className={`${card} flex flex-col gap-3`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 font-semibold text-white">
                <BookOpen className="size-4 text-primary" aria-hidden /> {t("myTable.tracking")}
              </h3>
              <Link href={`/games/${path}/products`} className="text-sm text-primary hover:underline">
                {t("myTable.range")}
              </Link>
            </div>
            {counts.size === 0 ? (
              <p className="text-sm text-gray-400">{t("myTable.trackingEmpty")}</p>
            ) : (
              <ul className="flex flex-col gap-1.5 text-sm">
                {TRACKING_STATUSES.filter((status) => counts.has(status)).map((status) => (
                  <li key={status}>
                    <Link
                      href={`/games/${path}/products?suivi=${status}`}
                      className="flex justify-between rounded-md px-2 py-1.5 text-gray-200 hover:bg-white/5"
                    >
                      <span>{t(`myTable.status.${status}`)}</span>
                      <span className="text-gray-400">{t("myTable.trackingCount", { count: counts.get(status) ?? 0 })}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** Les fiches de personnage du jeu : modèles officiels et des joueurs, puis les pré-tirés publics. */
export async function GameSheets({ game, userId }: { game: Game; userId: string | null }) {
  if (!game.features?.characters) return null;
  const [t, locale] = await Promise.all([getTranslations("Games.detail"), getLocale()]);
  const path = gamePath(game);
  const [templates, pregens] = await Promise.all([listGameTemplates(game.id, locale, 4), listPregens(game.id, userId, locale)]);
  const official = templates.filter((template) => template.official);
  const community = templates.filter((template) => !template.official).slice(0, 4 - Math.min(official.length, 2) * 2);
  const shownPregens = pregens.slice(0, Math.max(0, 4 - Math.min(official.length, 2) * 2 - community.length));
  const newHref = `/games/${path}/characters?new=1`;
  const wizardHref = wizardForGame(game.slug) ? `/games/${path}/characters/wizard` : null;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className={sectionTitle}>{t("sheets.title")}</h2>
        <Link href={`/games/${path}/characters`} className="text-sm text-primary hover:underline">
          {t("sheets.seeAll")}
        </Link>
      </div>
      {templates.length === 0 && pregens.length === 0 ? (
        <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
          <p className="text-gray-300">{t("sheets.empty")}</p>
          <Button asChild variant="outline">
            <Link href="/characters/templates">
              <LayoutTemplate /> {t("sheets.editor")}
            </Link>
          </Button>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {official.slice(0, 2).map((template) => (
            <div key={template.id} className="flex flex-col gap-3 rounded-xl bg-[#fbfaf6] p-6 text-[#1b1a18] sm:col-span-2">
              <span className="font-mono text-[11px] uppercase tracking-widest text-[#7a2f22]">{t("sheets.official")}</span>
              <h3 className="font-serif text-2xl font-bold">{template.name}</h3>
              {template.description && <p className="text-sm leading-relaxed text-[#4a4640]">{template.description}</p>}
              <div className="mt-auto flex flex-wrap items-center gap-3">
                <Link href={newHref} className="rounded-lg bg-[#1b1a18] px-4 py-2.5 text-sm font-semibold text-[#fbfaf6] hover:bg-black">
                  {t("sheets.create")}
                </Link>
                {wizardHref && (
                  <Link href={wizardHref} className="rounded-lg border border-[#1b1a18] px-4 py-2.5 text-sm font-semibold hover:bg-[#1b1a18]/5">
                    {t("sheets.wizard")}
                  </Link>
                )}
              </div>
            </div>
          ))}
          {community.map((template) => (
            <div key={template.id} className={`${card} flex flex-col gap-2`}>
              <span className="font-mono text-[11px] uppercase tracking-wider text-gray-400">{t("sheets.community")}</span>
              <h3 className="font-semibold text-white">{template.name}</h3>
              <p className="text-xs text-gray-400">
                {[template.ownerName ? t("sheets.by", { name: template.ownerName }) : null, t("sheets.used", { count: template.usageCount })]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              <Link href={`/characters/templates/${template.id}`} className="mt-auto text-sm text-primary hover:underline">
                {t("sheets.open")}
              </Link>
            </div>
          ))}
          {shownPregens.map((pregen) => (
            <Link key={pregen.id} href={`/characters/${pregen.id}`} className={`${card} flex flex-col gap-2 hover:border-primary/50`}>
              <span className="font-mono text-[11px] uppercase tracking-wider text-gray-400">{t("sheets.pregen")}</span>
              <span className="flex items-center gap-3">
                <Portrait src={pregen.portrait} name={pregen.name} size="sm" />
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-white">{pregen.name}</span>
                  {pregen.ownerName && <span className="block truncate text-xs text-gray-400">{t("sheets.by", { name: pregen.ownerName })}</span>}
                </span>
              </span>
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}

/** La librairie du jeu : les ressources les plus populaires, et l'accès à chaque type. */
export async function GameLibrary({ game, userId }: { game: Game; userId: string | null }) {
  if (!game.features?.library) return null;
  const t = await getTranslations("Games.detail");
  const tl = await getTranslations("Library");
  const path = gamePath(game);
  const { resources } = await searchResources({ gameId: game.id, sort: "popular", page: 1, limit: 4 }, userId ?? undefined);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 className={sectionTitle}>{t("library.title", { game: game.name })}</h2>
        <div className="flex gap-4 text-sm">
          <Link href={`/games/${path}/library`} className="text-primary hover:underline">
            {t("library.browse")}
          </Link>
          <Link href={`/library/new?gameId=${game.id}`} className="inline-flex items-center gap-1 text-primary hover:underline">
            <Plus className="size-4" aria-hidden /> {t("library.publish")}
          </Link>
        </div>
      </div>
      <nav className="flex flex-wrap gap-2" aria-label={t("library.title", { game: game.name })}>
        <Link href={`/games/${path}/library`} className="rounded-full bg-primary px-3.5 py-1.5 text-sm font-semibold text-primary-foreground">
          {t("library.all")}
        </Link>
        {RESOURCE_KINDS.map((kind) => {
          const Icon = KIND_ICONS[kind];
          return (
            <Link
              key={kind}
              href={`/games/${path}/library?kind=${kind}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3.5 py-1.5 text-sm text-gray-200 hover:bg-white/10"
            >
              <Icon className="size-3.5" aria-hidden /> {tl(`kinds.${kind}`)}
            </Link>
          );
        })}
      </nav>
      {resources.length === 0 ? (
        <div className={`${card} flex flex-wrap items-center justify-between gap-4`}>
          <p className="flex items-center gap-2 text-gray-300">
            <LibraryBig className="size-5 text-gray-400" aria-hidden /> {t("library.empty")}
          </p>
          <Button asChild>
            <Link href={`/library/new?gameId=${game.id}`}>
              <Plus /> {t("library.publish")}
            </Link>
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {resources.map((resource) => (
            <ResourceCard key={resource.id} resource={resource} compact />
          ))}
        </div>
      )}
    </section>
  );
}
