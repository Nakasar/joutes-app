import type { ContributorRank } from "./reputation";

/**
 * Les couleurs des rangs, reprises des métaux des succès (bronze, argent, or).
 * Écrites en clair parce que le cadre de l'avatar est un SVG. Hors du module
 * client des badges, pour que les composants serveur puissent les lire.
 */
export const RANK_STYLES: Record<ContributorRank, { text: string; ring: string }> = {
  page: { text: "text-muted-foreground", ring: "#7b8590" },
  squire: { text: "text-[#b06d36] dark:text-[#d99a62]", ring: "#b06d36" },
  knight: { text: "text-[#6d7a88] dark:text-[#b9c3ce]", ring: "#b9c3ce" },
  banneret: { text: "text-[#a77a12] dark:text-[#e8c053]", ring: "#e3b23c" },
  herald: { text: "text-[#2a9cc8] dark:text-[#5fd6f5]", ring: "#3cc6ef" },
  constable: { text: "text-[#a77a12] dark:text-[#e8c053]", ring: "#e3b23c" },
};
