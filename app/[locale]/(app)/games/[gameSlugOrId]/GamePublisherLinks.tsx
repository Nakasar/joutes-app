import { getTranslations } from "next-intl/server";

import { SocialLinkIcon } from "@/components/SocialLinkIcon.tsx";
import { readGameLinks } from "@/lib/constants/game-links.ts";
import { readLinkKind } from "@/lib/users/links.ts";
import type { Game } from "@/lib/types/Game";

/**
 * Le site de l'éditeur et ses réseaux, en pied de fiche éditorial discret.
 *
 * Placée en fin de fiche, avec la communauté : ces liens mènent **hors** de
 * Joutes, et les proposer avant les outils du jeu inviterait à partir avant
 * d'avoir vu ce qu'il y a ici.
 *
 * L'icône est déduite du domaine, jamais du nom du champ. Deux raisons : la
 * règle est déjà celle des profils (`lib/users/links.ts`), et un lien collé
 * dans le mauvais champ afficherait sinon la marque d'un réseau qui n'est pas
 * le sien.
 *
 * Rien à afficher, rien du tout : un jeu sans liens n'a pas de cadre vide.
 */
export default async function GamePublisherLinks({ game }: { game: Game }) {
  const links = readGameLinks(game.links);

  if (links.length === 0) {
    return null;
  }

  const t = await getTranslations("Games.detail.links");

  return (
    <section className="flex flex-col justify-between gap-5 border-t border-white/[0.08] pt-8 md:flex-row md:items-center">
      <div className="space-y-1">
        <h2 className="text-base font-semibold text-white">{t("title")}</h2>
        <p className="text-xs text-white/55">{t("description", { gameName: game.name })}</p>
      </div>

      <ul className="flex flex-wrap gap-2">
        {links.map((link) => (
          <li key={link.key}>
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.05] px-3 py-2 text-xs font-medium text-white/80 backdrop-blur-sm transition-colors hover:border-white/25 hover:bg-white/[0.12] hover:text-white"
            >
              <SocialLinkIcon kind={readLinkKind(link.url)} className="size-3.5 shrink-0" />
              <span>{link.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
