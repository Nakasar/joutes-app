import type { Metadata } from "next";

/**
 * Les champs Open Graph communs à toutes les pages.
 *
 * Next fusionne `openGraph` à plat : une page qui en écrit un remplace celui du
 * layout racine en entier (et perd aussi l'image `opengraph-image` héritée d'un
 * dossier parent). D'où la règle du site :
 * - une page n'écrit pas `openGraph` pour son titre ou sa description : Next
 *   reprend `title` et `description` quand `openGraph` n'en a pas ;
 * - une page qui a une image à elle (bannière, carte, couverture) passe par
 *   {@link ogImage}, qui n'écrit rien quand l'image manque : la page garde alors
 *   l'image `opengraph-image` de son dossier ou du plus proche parent.
 */
export const OG_DEFAULTS = { siteName: "Joutes", type: "website" } as const;

type OgImageInput = string | { url: string; width?: number; height?: number; alt?: string } | null | undefined;

/**
 * Les métadonnées qui posent une image d'aperçu propre à la page, ou rien.
 *
 * `openGraph.images: []` (ou `undefined`) masque l'image héritée sans en mettre
 * d'autre : un lien partagé sur Discord n'a alors plus d'image du tout. Ici,
 * sans image, on ne touche pas à `openGraph`.
 */
export function ogImage(image: OgImageInput, extra: { type?: "website" | "article"; title?: string; description?: string } = {}): Pick<Metadata, "openGraph"> {
  if (!image || (typeof image === "object" && !image.url)) return {};
  return {
    openGraph: {
      ...OG_DEFAULTS,
      ...(extra.type ? { type: extra.type } : {}),
      ...(extra.title ? { title: extra.title } : {}),
      ...(extra.description ? { description: extra.description } : {}),
      images: [image],
    },
  };
}
