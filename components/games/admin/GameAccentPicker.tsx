"use client";

import { RotateCcw } from "lucide-react";
import { GAME_ACCENT_PALETTE, normalizeGameAccent } from "@/lib/games/theme";
import { cn } from "@/lib/utils";

type GameAccentPickerProps = {
  id: string;
  value: string;
  onChange: (next: string) => void;
};

/**
 * Sélecteur d'accent pour la fiche publique d'un jeu.
 *
 * Propose la palette testée sur fond sombre, un sélecteur couleur natif / code
 * hex libre, et un retour à la teinte neutre par défaut.
 */
export function GameAccentPicker({ id, value, onChange }: GameAccentPickerProps) {
  const normalized = normalizeGameAccent(value);

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        {GAME_ACCENT_PALETTE.map((swatch) => {
          const active = normalized === swatch.color.toLowerCase();
          return (
            <button
              key={swatch.color}
              type="button"
              aria-label={swatch.label}
              aria-pressed={active}
              title={`${swatch.label} (${swatch.color})`}
              onClick={() => onChange(active ? "" : swatch.color.toLowerCase())}
              className={cn(
                "size-8 rounded-full border-2 transition-transform hover:scale-105 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active ? "scale-110 border-foreground shadow-sm" : "border-transparent",
              )}
              style={{ backgroundColor: swatch.color }}
            />
          );
        })}

        <label className="inline-flex items-center gap-2 rounded-lg border border-input bg-background px-2.5 py-1.5 text-xs text-muted-foreground">
          <input
            type="color"
            aria-label="Choisir une couleur personnalisée"
            value={normalized ?? "#f59e0b"}
            onChange={(e) => onChange(e.target.value.toLowerCase())}
            className="size-5 cursor-pointer rounded border-0 bg-transparent p-0"
          />
          <input
            id={id}
            type="text"
            inputMode="text"
            placeholder="#f59e0b"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            className="w-20 bg-transparent font-mono text-xs text-foreground focus:outline-none"
          />
        </label>

        {value.trim().length > 0 && (
          <button
            type="button"
            onClick={() => onChange("")}
            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            Par défaut
          </button>
        )}
      </div>

      <p className="text-xs text-muted-foreground">
        Teinte le halo de l&apos;icône, les boutons mis en avant et les onglets actifs de la fiche du jeu.
      </p>
    </div>
  );
}
