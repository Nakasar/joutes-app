"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Library } from "lucide-react";

import type { ResourcePage } from "@/lib/db/library-resources";
import { ResourceCard } from "./ResourceCard";

/**
 * « Ressources de la communauté » sur la fiche d'un produit : les aides,
 * scénarios et guides qui le nomment, ou qui nomment une autre édition du
 * même titre. Rien n'est affiché tant qu'il n'y en a pas : une boîte de
 * boosters n'a pas à annoncer une rubrique vide.
 */
export function ProductResourcesSection({ gameSlug, productId }: { gameSlug: string; productId: string }) {
  const t = useTranslations("Library");
  const [page, setPage] = useState<ResourcePage | null>(null);

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({ gameId: gameSlug, productId, limit: "6" });
    void fetch(`/api/library/resources?${params.toString()}`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: ResourcePage | null) => {
        if (!cancelled) setPage(data);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [gameSlug, productId]);

  if (!page || page.total === 0) return null;

  return (
    <section className="flex flex-col gap-2 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="inline-flex items-center gap-2 text-sm font-semibold">
            <Library className="size-4 text-primary" />
            {t("product.title")}
          </h3>
          <p className="text-xs text-muted-foreground">{t("product.subtitle")}</p>
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {page.resources.map((resource) => (
          <ResourceCard key={resource.id} resource={resource} compact />
        ))}
      </div>
    </section>
  );
}
