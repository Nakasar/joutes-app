import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";

import { PlayShell, type PlayPageProps } from "@/app/[locale]/(app)/games/riftbound/play/PlayShell.tsx";
import { DnpLobby } from "@/components/play/dnp/DnpLobby.tsx";

export async function generateMetadata({ params }: PlayPageProps): Promise<Metadata> {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("Games.PlayDnp");
  return {
    title: `Joutes - ${t("title")}`,
    description: t("description"),
    openGraph: {
      url: "https://www.joutes.app/games/dnp/play",
      siteName: "Joutes",
      title: `Joutes - ${t("title")}`,
      description: t("description"),
    },
  };
}

export default function DnpPlayPage({ params }: PlayPageProps) {
  return (
    <PlayShell params={params} back="game" game="dnp">
      <DnpLobby />
    </PlayShell>
  );
}
