import type { Metadata } from "next";
import { pageAlternates } from "@/lib/seo/page-alternates.ts";
import {readGameBySlugOrId} from "@/lib/db/games-cached.ts";
import { Link } from "@/i18n/navigation.ts";
import {getTranslations, setRequestLocale} from "next-intl/server";
import {GameToolsNavBar} from "@/components/games/GameToolsNavBar.tsx";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; gameSlugOrId: string }> }): Promise<Metadata> {
  const { locale, gameSlugOrId } = await params;
  setRequestLocale(locale);
  const [game, t] = await Promise.all([readGameBySlugOrId(gameSlugOrId), getTranslations("Games")]);
  if (!game) return {};
  return { alternates: await pageAlternates(`/games/${game.slug ?? gameSlugOrId}/rules`), title: t("rules.title", { gameName: game.name }), description: t("rules.description", { gameName: game.name }) };
}

export default async function GameRulesPage({params}: { params: Promise<{ locale: string; gameSlugOrId: string }> }) {
  const {locale, gameSlugOrId} = await params;
  // Sans cet appel, les fonctions serveur de next-intl lisent la langue à la
  // requête, ce qui suffit à rendre toute la route dynamique.
  setRequestLocale(locale);

  const game = await readGameBySlugOrId(gameSlugOrId);
  const t = await getTranslations("Games");
  if (!game?.features?.rules) {
    return (
      <div className="container mx-auto p-6">
        <GameToolsNavBar gameSlug={gameSlugOrId} currentTab={'rules'}/>
        <div className="flex flex-row flex-wrap justify-between">
          <div className="flex flex-row flex-wrap gap-4">
            <h1 className="text-3xl font-bold mb-4">{t("rules.notFoundTitle")}</h1>
          </div>
        </div>
        <p>{t("rules.notFoundDescription")}</p>
      </div>
    )
  }

  const rulesDocuments = [{
    id: 'tr',
    name: t("rules.documents.tournamentRegulation"),
  }, {
    id: 'cr',
    name: t("rules.documents.coreRules"),
  }];

  return (
    <div className="container mx-auto p-6">
      <GameToolsNavBar gameSlug={gameSlugOrId} currentTab={'rules'}/>
      <div className="flex flex-row flex-wrap justify-between">
        <div className="flex flex-row flex-wrap gap-4">
          <h1 className="text-3xl font-bold mb-4">{t("rules.title", {gameName: game.name})}</h1>
        </div>
      </div>
      <p className="mb-6">{t("rules.description", {gameName: game.name})}</p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {rulesDocuments.map(doc => (
          <Link
            key={doc.id}
            href={`/games/${game.slug}/rules/${doc.id}`}
            className="block p-4 border rounded-lg hover:bg-gray-50 transition-colors"
          >
            <h2 className="text-xl font-semibold">{doc.name}</h2>
          </Link>
        ))}
      </div>
    </div>
  );

}
