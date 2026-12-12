import type { ReactNode } from "react";
import { notFound } from "next/navigation";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { GameToolsNavBar } from "@/components/games/GameToolsNavBar.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Link } from "@/i18n/navigation.ts";
import { readGameBySlugOrId } from "@/lib/db/games-cached.ts";

/**
 * L'habillage commun des pages de jeu : titre, retour, barre d'outils. La
 * fonctionnalité « Jouer » se coche dans l'administration du jeu ; sans elle,
 * ces pages n'existent pas.
 */
export type PlayPageProps = { params: Promise<{ locale: string }> };

type PlayShellProps = PlayPageProps & {
  back: "game" | "lobby";
  /** Le jeu dont c'est la page Jouer ; Riftbound sans précision. */
  game?: "riftbound" | "swu" | "cp" | "dnp" | "neuro";
  children: ReactNode;
};

export async function PlayShell({ params, back, game: slug = "riftbound", children }: PlayShellProps) {
  // Sans cet appel, next-intl lit la langue à la requête et toute la route
  // devient dynamique ; la langue, elle, est énumérée statiquement.
  const { locale } = await params;
  setRequestLocale(locale);

  const t = await getTranslations("Games.Play");
  const words = { swu: "Games.PlaySwu", cp: "Games.PlayCp", dnp: "Games.PlayDnp", neuro: "Games.PlayNeuro" } as const;
  const title = slug === "riftbound" ? t("title") : (await getTranslations(words[slug]))("title");
  const game = await readGameBySlugOrId(slug);
  if (!game?.features?.play) notFound();

  return (
    <div className="mx-auto w-full max-w-[112rem] p-4 sm:p-6">
      <GameToolsNavBar gameSlug={slug} currentTab="play" />
      <div className="mb-4 flex flex-row flex-wrap items-center gap-4">
        {/* Le fil d'Ariane ramène au jeu ; dans une partie, ce bouton ramène au salon. */}
        {back === "lobby" && (
          <Button asChild variant="outline">
            <Link href={`/games/${slug}/play`}>
              ← <span className="hidden lg:inline">{t("backToLobby")}</span>
            </Link>
          </Button>
        )}
        <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
      </div>
      {children}
    </div>
  );
}
