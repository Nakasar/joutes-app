"use client";

import { useTranslations } from "next-intl";
import { ArrowLeft, Search } from "lucide-react";
import { Button } from "@/components/ui/button.tsx";

/**
 * L'écran d'absence du site, rendu dans le layout (en-tête et pied compris).
 *
 * Des `<a>` plutôt que le `Link` localisé, pour la même raison que
 * `games/[gameSlugOrId]/not-found.tsx` : le `Link` lit le chemin courant et
 * suspendrait la coquille de chaque route du sous-arbre. Le proxy retrouve la
 * langue par le cookie.
 */
export default function NotFound() {
  const t = useTranslations("Navigation.notFound");
  return (
    <div className="container mx-auto flex min-h-[60vh] items-center justify-center px-4 py-16">
      <div className="max-w-xl space-y-6 text-center">
        <div className="text-8xl font-bold text-muted-foreground/20">404</div>
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">{t("title")}</h1>
        <p className="text-lg text-muted-foreground">{t("description")}</p>
        <div className="flex flex-col flex-wrap items-center justify-center gap-3 sm:flex-row">
          <Button asChild variant="secondary">
            <a href="/games">
              <Search className="mr-2 size-4" />
              {t("games")}
            </a>
          </Button>
          <Button asChild>
            <a href="/">
              <ArrowLeft className="mr-2 size-4" />
              {t("home")}
            </a>
          </Button>
        </div>
      </div>
    </div>
  );
}
