"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button.tsx";

/**
 * L'écran d'une page en panne, rendu dans le layout (en-tête et pied compris).
 * Le détail part dans les journaux, jamais à l'écran : seul le repère (`digest`)
 * s'affiche, pour qu'un signalement mène à la bonne ligne.
 */
export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  const t = useTranslations("Navigation.error");

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="container mx-auto flex min-h-[60vh] items-center justify-center px-4 py-16">
      <div className="max-w-xl space-y-6 text-center">
        <h1 className="text-3xl font-bold tracking-tight md:text-4xl">{t("title")}</h1>
        <p className="text-lg text-muted-foreground">{t("description")}</p>
        <div className="flex flex-col flex-wrap items-center justify-center gap-3 sm:flex-row">
          <Button onClick={() => retry()}>
            <RotateCcw className="mr-2 size-4" />
            {t("retry")}
          </Button>
          <Button asChild variant="secondary">
            {/* Un `<a>` : recharger tout le site est ici le but. */}
            <a href="/">
              <ArrowLeft className="mr-2 size-4" />
              {t("home")}
            </a>
          </Button>
        </div>
        {error.digest && <p className="text-xs text-muted-foreground">{t("reference", { digest: error.digest })}</p>}
      </div>
    </div>
  );
}
