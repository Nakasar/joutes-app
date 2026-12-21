import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

/** Sans titre propre, une adresse perdue s'affichait sous celui de l'accueil. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Navigation.notFound");
  return { title: t("title"), robots: { index: false, follow: false } };
}

/**
 * Toute adresse qu'aucune route ne sert. Sans elle, Next répondait par sa page
 * 404 brute, en anglais et sans le cadre du site ; `notFound()` rend à la place
 * `../not-found.tsx`, dans le layout, avec l'en-tête et la langue du visiteur.
 */
export default function CatchAllPage() {
  notFound();
}
