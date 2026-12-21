import { readAllGames } from "@/lib/db/games-cached.ts";
import { getTranslations } from "next-intl/server";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import GamesExplorer from "./GamesExplorer.tsx";
import type { Metadata } from "next";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("PageMetadata.games");
  return {
    alternates: await pageAlternates("/games"),
    title: t("title"),
    description: t("description"),
    keywords: ["jeux de cartes à collectionner", "tcg", "jeux de plateau", "règles du jeu", "rulings", "riftbound", "lorcana", "altered"],
  };
}

/**
 * Le catalogue ne dépend ni de la session ni de l'URL : lu en cache, il prérend
 * entièrement. Le `await connection()` qui était ici débloquait le pilote Mongo
 * au prix du rendu à la requête — la mise en cache règle les deux.
 */
export default async function GamesPage() {
  const games = await readAllGames();

  return <GamesExplorer games={games} />;
}
