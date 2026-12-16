import { getTranslations } from "next-intl/server";
import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";
import { markdownToText } from "@/lib/rich-text/markdown";
import { buildGameOgImage, buildOgImage, type OgVariant } from "@/lib/og.tsx";

/**
 * Les images d'aperçu (Open Graph) des sections du site, dans la langue de la
 * page. Chaque `opengraph-image.tsx` de section n'est qu'un appel à l'une de
 * ces fonctions ; l'image vaut pour la section et toutes ses sous-pages qui
 * n'ont pas d'image à elles (voir lib/seo/open-graph.ts).
 */

/** Coupe un texte trop long pour l'image, au dernier mot entier. */
export function clipText(text: string, max: number) {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).replace(/[\s,;:.]+$/, "")}…`;
}

type SectionKey = "library" | "characters" | "tournaments" | "quizz" | "trade" | "friends";

const SECTION_VARIANTS: Record<SectionKey, OgVariant> = {
  library: "library",
  characters: "characters",
  tournaments: "tournaments",
  quizz: "quiz",
  trade: "trade",
  friends: "users",
};

/** Une section sans jeu : titre et accroche traduits, maquette de la section. */
export async function sectionOgImage(locale: string, section: SectionKey) {
  const t = await getTranslations({ locale, namespace: "OpenGraph" });
  return buildOgImage({
    title: t(`${section}Title`),
    subtitle: t(`${section}Subtitle`),
    variant: SECTION_VARIANTS[section],
  });
}

/** La page d'un jeu et ses outils : nom, bannière en fond, icône en surtitre. */
export async function gameOgImage(locale: string, gameSlugOrId: string) {
  const [game, t] = await Promise.all([
    readGameBySlugOrId(gameSlugOrId),
    getTranslations({ locale, namespace: "OpenGraph" }),
  ]);
  if (!game) {
    return buildOgImage({ title: "Joutes", subtitle: t("gameSubtitle", { gameName: "" }), variant: "games" });
  }
  const description = clipText(markdownToText(game.description ?? ""), 140);
  return buildGameOgImage({
    title: game.name,
    subtitle: description || t("gameSubtitle", { gameName: game.name }),
    banner: game.banner,
    icon: game.icon,
  });
}

/** Le quiz du jour d'un jeu : « Quiz du jour Riftbound », une question en maquette, la série. */
export async function dailyQuizOgImage(locale: string, gameSlugOrId: string) {
  const [game, t, tq] = await Promise.all([
    readGameBySlugOrId(gameSlugOrId),
    getTranslations({ locale, namespace: "OpenGraph" }),
    getTranslations({ locale, namespace: "DailyQuiz" }),
  ]);
  const gameName = game?.name ?? "";
  return buildGameOgImage({
    title: tq("title", { gameName }).trim(),
    subtitle: tq("shareDescription", { gameName }),
    banner: game?.banner,
    icon: game?.icon,
    variant: "quiz",
    quizLabels: { badge: t("dailyQuizBadge"), streak: t("dailyQuizStreak") },
  });
}

/** La page Jouer d'un jeu : « Jouer à Riftbound », une table en maquette. */
export async function playOgImage(locale: string, gameSlug: string, namespace: string) {
  const [game, t, tp] = await Promise.all([
    readGameBySlugOrId(gameSlug),
    getTranslations({ locale, namespace: "OpenGraph" }),
    getTranslations({ locale, namespace }),
  ]);
  return buildGameOgImage({
    title: tp("title"),
    subtitle: t("playSubtitle"),
    banner: game?.banner,
    icon: game?.icon,
    variant: "play",
  });
}
