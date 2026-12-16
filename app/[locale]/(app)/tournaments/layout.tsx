import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import ClientMessages from "@/components/i18n/ClientMessages";

/** Titre et description par défaut de la section, repris par l'aperçu des liens partagés. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("OpenGraph");
  return { title: t("tournamentsTitle"), description: t("tournamentsSubtitle") };
}

/** Les textes que les composants client de cette section lisent (`i18n/client-messages.ts`). */
export default function TournamentsLayout({ children }: { children: React.ReactNode }) {
  return <ClientMessages section="tournaments">{children}</ClientMessages>;
}
