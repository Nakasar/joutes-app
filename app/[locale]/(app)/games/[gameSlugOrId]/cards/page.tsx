import {CardsComponent} from "@/app/[locale]/(app)/games/[gameSlugOrId]/cards/components.tsx";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import {Metadata} from "next";
import {readGameBySlugOrId} from "@/lib/db/games-cached.ts";
import {notFound} from "next/navigation";
import {Suspense} from "react";
import { getLocale, getTranslations } from "next-intl/server";
import { getCatalogLanguages } from "@/lib/db/cards";
import { defaultGalleryLanguage, getGameLanguages } from "@/lib/constants/card-languages";
import {GameToolsNavBar} from "@/components/games/GameToolsNavBar.tsx";
import {
  GameToolGridSkeleton,
  GameToolHeaderSkeleton,
} from "@/components/games/GameToolSkeletons.tsx";

type GameParams = Promise<{ gameSlugOrId: string }>;

export async function generateMetadata({
                                         params
                                       }: {
  params: GameParams
}): Promise<Metadata> {
  const {gameSlugOrId} = await params;
  const game = await readGameBySlugOrId(gameSlugOrId);
  const t = await getTranslations("Games");

  if (!game) {
    return {
      title: t("cards.metadata.notFoundTitle"),
    };
  }

  return {
    alternates: await pageAlternates(`/games/${game.slug ?? gameSlugOrId}/cards`),
    title: t("cards.metadata.title", { gameName: game.name }),
    description: t("cards.metadata.description", { gameName: game.name }),
  };
}

/**
 * Deux frontières : l'en-tête ne dépend que du jeu, la galerie a sa propre
 * mécanique de recherche et n'a pas besoin d'attendre le titre.
 */
export default function CardsPage({ params }: { params: GameParams }) {
  return (
    <div className="container mx-auto p-6">
      <Suspense fallback={<GameToolHeaderSkeleton />}>
        <CardsHeader params={params} />
      </Suspense>

      <Suspense fallback={<GameToolGridSkeleton cards={9} />}>
        <CardsGallery params={params} />
      </Suspense>
    </div>
  );
}

async function CardsHeader({ params }: { params: GameParams }) {
  const {gameSlugOrId} = await params;
  const t = await getTranslations("Games");

  // Le slug canonique, pas celui de l'URL : entrée par identifiant, la page
  // afficherait des liens en `/games/<id>/…` à côté d'une barre d'outils qui
  // pointe ailleurs. La lecture est la même que celle de la barre d'outils, et
  // elle est en cache : elle ne coûte rien de plus.
  const game = await readGameBySlugOrId(gameSlugOrId);
  const gameSlug = game?.slug ?? gameSlugOrId;

  return (
    <>
      <GameToolsNavBar gameSlug={gameSlug} currentTab={'cards'} />
      <div className="flex flex-row flex-wrap justify-between">
      <div className="flex flex-row flex-wrap gap-4">
        <h1 className="text-3xl font-bold mb-6">{t("cards.search.title")}</h1>
      </div>
    </div>
    </>
  );
}

async function CardsGallery({ params }: { params: GameParams }) {
  const {gameSlugOrId} = await params;

  const game = await readGameBySlugOrId(gameSlugOrId);
  if (!game || !game.slug) notFound();

  const [locale, catalogLanguages] = await Promise.all([getLocale(), getCatalogLanguages(game.id)]);
  // Celles du catalogue, pas celles que le jeu propose : il s'agit de savoir
  // quelles cartes la galerie peut montrer.
  const defaultLanguage = defaultGalleryLanguage(locale, getGameLanguages(null, catalogLanguages));

  return <CardsComponent gameSlug={game.slug} defaultLanguage={defaultLanguage} />;
}
