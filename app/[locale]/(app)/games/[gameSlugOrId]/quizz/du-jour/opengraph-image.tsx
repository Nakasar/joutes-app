import { dailyQuizOgImage } from "@/lib/og-sections.tsx";

export const alt = "Quiz du jour - Joutes";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

/** Le quiz du jour, ses archives et ses questions passées. */
export default async function Image({ params }: { params: Promise<{ locale: string; gameSlugOrId: string }> }) {
  const { locale, gameSlugOrId } = await params;
  return dailyQuizOgImage(locale, gameSlugOrId);
}
