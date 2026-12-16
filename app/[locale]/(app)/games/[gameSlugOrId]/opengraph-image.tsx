import { gameOgImage } from "@/lib/og-sections.tsx";

export const alt = "Jeu - Joutes";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Le jeu et toutes ses pages d'outils qui n'ont pas d'image à elles. */
export default async function Image({ params }: { params: Promise<{ locale: string; gameSlugOrId: string }> }) {
  const { locale, gameSlugOrId } = await params;
  return gameOgImage(locale, gameSlugOrId);
}
