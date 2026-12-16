import { playOgImage } from "@/lib/og-sections.tsx";

export const alt = "Jouer - Joutes";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  return playOgImage(locale, "neuro", "Games.PlayNeuro");
}
