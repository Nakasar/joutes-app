import type { CSSProperties } from "react";
import type { Game } from "@/lib/types/Game";

/**
 * Palette d'accents proposée pour l'aura d'une fiche de jeu.
 *
 * Chaque teinte a été choisie pour rester lisible sur le fond sombre de la
 * fiche (`/games/[gameSlugOrId]`) tout en offrant un contraste net sur les
 * badges et boutons pleins. L'administrateur peut aussi saisir un code hex
 * libre.
 */
export const GAME_ACCENT_PALETTE = [
  { color: "#F59E0B", label: "Ambre" },
  { color: "#22D3EE", label: "Cyan" },
  { color: "#34D399", label: "Émeraude" },
  { color: "#A78BFA", label: "Violet" },
  { color: "#F87171", label: "Corail" },
  { color: "#F472B6", label: "Rose" },
] as const;

export const GAME_ACCENT_HEX_PATTERN = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

function expandHex(hex: string): string {
  if (hex.length === 4) {
    return `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
  }
  return hex;
}

/**
 * Luminance relative WCAG 2.1 d'une couleur hexadécimale : décide si le texte
 * posé sur un bouton plein teinté doit être sombre ou clair.
 */
function relativeLuminance(hex: string): number {
  const value = expandHex(hex);
  const channels = [1, 3, 5].map((offset) => {
    const channel = parseInt(value.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

export type GameAccent = {
  /** Accent normalisé en `#rrggbb`, ou `null` si aucun accent n'est configuré. */
  color: string | null;
  /** Variables CSS à poser sur le conteneur `.game-theme` de la fiche. */
  style: CSSProperties;
};

/**
 * Normalise une chaîne hexadécimale en `#rrggbb`, ou renvoie `null` si invalide.
 */
export function normalizeGameAccent(raw?: string | null): string | null {
  const trimmed = raw?.trim();
  if (!trimmed || !GAME_ACCENT_HEX_PATTERN.test(trimmed)) {
    return null;
  }
  return expandHex(trimmed).toLowerCase();
}

/**
 * Traduit l'accent configuré d'un jeu en variables CSS `--game-accent` et
 * `--game-accent-foreground`. Sans accent valide, rien n'est posé et
 * `.game-theme` utilise sa teinte neutre par défaut.
 */
export function readGameAccent(game: Pick<Game, "accentColor">): GameAccent {
  const color = normalizeGameAccent(game.accentColor);

  if (!color) {
    return { color: null, style: {} };
  }

  const foreground = relativeLuminance(color) > 0.4 ? "oklch(0.16 0.02 80)" : "oklch(0.99 0 0)";

  return {
    color,
    style: {
      "--game-accent": color,
      "--game-accent-foreground": foreground,
    } as CSSProperties,
  };
}
