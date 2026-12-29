"use client";

import { type ComponentProps, useState } from "react";

import { Link } from "@/i18n/navigation";

/**
 * Un lien qui ne précharge sa page qu'au survol, au toucher ou au focus.
 *
 * `Link` précharge toute page dont le lien est à l'écran. Sur les liens présents
 * partout (barre, pied de page, fil d'Ariane), chaque page ouverte demandait
 * ainsi une trentaine de pages que presque personne n'ouvre : 83 % des requêtes
 * du site quand un robot a parcouru les fiches de cartes, le 29 déc. 2026.
 *
 * Tout lien répété de page en page passe par ici ; `Link` reste le bon choix
 * dans le contenu d'une page.
 */
export function QuietLink({ onPointerEnter, onFocus, ...props }: Omit<ComponentProps<typeof Link>, "prefetch">) {
  const [wanted, setWanted] = useState(false);

  return (
    <Link
      {...props}
      // `null` rend à Next son préchargement ordinaire.
      prefetch={wanted ? null : false}
      onPointerEnter={(event) => {
        setWanted(true);
        onPointerEnter?.(event);
      }}
      onFocus={(event) => {
        setWanted(true);
        onFocus?.(event);
      }}
    />
  );
}
