/**
 * L'adresse d'une illustration de carte, à la taille où elle s'affiche.
 *
 * Seul l'hôte des cartes Riftbound (le CDN de Sanity) sert des originaux lourds
 * — des PNG de 800 Ko — et sait les réduire sur demande : la même vignette y
 * pèse alors vingt fois moins. Les autres éditeurs livrent déjà des images
 * légères, dont l'adresse est rendue telle quelle.
 */
const RESIZING_HOST = "cmsassets.rgpub.io";

/** Assez pour une vignette de 300 px de large sur un écran à densité double. */
export const CARD_THUMBNAIL_WIDTH = 600;

export function cardImageSrc(src: string, width: number): string {
  if (!src.startsWith(`https://${RESIZING_HOST}/sanity/images/`)) {
    return src;
  }

  const url = new URL(src);
  url.searchParams.set("w", String(width));
  url.searchParams.set("fit", "max");
  url.searchParams.set("fm", "webp");
  return url.toString();
}
