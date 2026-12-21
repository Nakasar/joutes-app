"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { Search, X } from "lucide-react";
import { RPG_VARIANT_SUGGESTIONS } from "@/lib/constants/rpg-products.ts";
import type { GameProductDetail, GameProductSummary } from "@/lib/db/products.ts";
import { getProductForVariant, searchProducts } from "./actions.ts";

const inputClass =
  "w-full px-3 py-2 border border-input rounded-lg focus:ring-2 focus:ring-ring focus:border-transparent";

/**
 * La variante d'un ouvrage : « Variante de » (à la création seulement) choisit
 * l'impression standard et reprend ses informations, « Variante » nomme
 * celle-ci. Laissée vide, le produit est l'impression standard.
 */
export default function ProductVariantFields({
  gameId,
  currentProductId,
  base,
  onPickBase,
  variant,
  onVariantChange,
  knownVariants = [],
}: {
  gameId: string;
  /** En modification : le produit lui-même, et pas de « Variante de ». */
  currentProductId?: string;
  base: GameProductDetail | null;
  onPickBase: (base: GameProductDetail | null) => void;
  variant: string;
  onVariantChange: (value: string) => void;
  /** Variantes déjà saisies dans ce jeu, proposées avec les suggestions. */
  knownVariants?: string[];
}) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GameProductSummary[]>([]);
  const [searching, setSearching] = useState(false);
  const [loading, setLoading] = useState(false);
  const sequence = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }

    const current = ++sequence.current;
    setSearching(true);
    const timeout = setTimeout(async () => {
      try {
        const found = await searchProducts(gameId, trimmed);
        if (current === sequence.current) {
          setResults(found.filter((product) => product.id !== currentProductId).slice(0, 8));
        }
      } finally {
        if (current === sequence.current) {
          setSearching(false);
        }
      }
    }, 300);

    return () => clearTimeout(timeout);
  }, [gameId, query, currentProductId]);

  const pick = async (summary: GameProductSummary) => {
    setLoading(true);
    try {
      const detail = await getProductForVariant(gameId, summary.id);
      if (detail) {
        onPickBase(detail);
        setQuery("");
        setResults([]);
      }
    } finally {
      setLoading(false);
    }
  };

  const suggestions = [...new Set([...RPG_VARIANT_SUGGESTIONS, ...knownVariants])];

  return (
    <div className="space-y-3 rounded-lg border border-input p-4">
      <div>
        <p className="text-sm font-medium text-foreground">Variante</p>
        <p className="text-xs text-muted-foreground">
          Collector, édition limitée… Une variante est un produit à part, avec son propre code-barres, qui compte
          pour le même titre que l&apos;impression standard.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {!currentProductId && (
          <div>
            <label className="mb-1 block text-sm text-foreground">Variante de</label>
            {base ? (
              <div className="flex items-center gap-2 rounded-lg border border-input px-2 py-1.5">
                {base.image ? (
                  <Image src={base.image} alt="" width={24} height={36} unoptimized className="h-9 w-6 rounded object-cover" />
                ) : null}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{base.name}</span>
                  <span className="block truncate font-mono text-xs text-muted-foreground">{base.id}</span>
                </span>
                <button
                  type="button"
                  onClick={() => onPickBase(null)}
                  className="text-muted-foreground hover:text-foreground"
                  aria-label="Retirer"
                >
                  <X className="size-4" />
                </button>
              </div>
            ) : (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <input aria-label="Livre de base, ESOR202FR…"
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Livre de base, ESOR202FR…"
                  className={`${inputClass} pl-9`}
                />
                {(results.length > 0 || searching || loading) && (
                  <ul className="absolute z-20 mt-1 max-h-72 w-full overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-lg">
                    {(searching || loading) && <li className="px-2 py-1 text-xs text-muted-foreground">Recherche…</li>}
                    {results.map((product) => (
                      <li key={product.id}>
                        <button
                          type="button"
                          onClick={() => void pick(product)}
                          className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left hover:bg-muted"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm">{product.name}</span>
                            <span className="block truncate font-mono text-xs text-muted-foreground">{product.id}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <p className="mt-1 text-xs text-muted-foreground">
              Reprend le nom, la ligne, le type et les attributs, sauf le code-barres, la référence et la date.
            </p>
          </div>
        )}

        <div>
          <label className="mb-1 block text-sm text-foreground">Variante</label>
          <input aria-label="Variante"
            type="text"
            list="product-variant-suggestions"
            value={variant}
            onChange={(e) => onVariantChange(e.target.value)}
            placeholder="Standard"
            className={inputClass}
          />
          <datalist id="product-variant-suggestions">
            {suggestions.map((suggestion) => (
              <option key={suggestion} value={suggestion} />
            ))}
          </datalist>
          <p className="mt-1 text-xs text-muted-foreground">Vide : l&apos;impression standard.</p>
        </div>
      </div>
    </div>
  );
}
