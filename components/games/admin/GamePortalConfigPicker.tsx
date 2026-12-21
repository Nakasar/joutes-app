"use client";

import { RotateCcw } from "lucide-react";
import type { GameFeatureFlags } from "@/lib/constants/game-features";
import {
  availableBentoTools,
  availablePortalTools,
  MAX_BENTO_SPOTLIGHTS,
  MAX_QUICK_DOCK_SHORTCUTS,
  PORTAL_TOOL_LABELS,
  type GameBentoToolKey,
  type GamePortalConfig,
  type GamePortalToolKey,
} from "@/lib/games/portal-config";
import { TOOL_ICONS } from "@/components/games/tool-icons";
import { cn } from "@/lib/utils";

type GamePortalConfigPickerProps = {
  idPrefix: string;
  slug?: string | null;
  features?: GameFeatureFlags;
  value: GamePortalConfig;
  onChange: (next: GamePortalConfig) => void;
};

const SELECT_CLASS =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-ring";

/**
 * Sélecteur de mise en avant pour la fiche publique d'un jeu :
 * - Action phare du dock Accès rapide
 * - Jusqu'à 3 raccourcis secondaires du dock
 * - Jusqu'à 2 cartes vedettes en tête de l'atelier Bento
 *
 * Ne propose que les outils activés sur le jeu. Un réglage vide retombe sur
 * le choix automatique de la plateforme.
 */
export function GamePortalConfigPicker({
  idPrefix,
  slug,
  features,
  value,
  onChange,
}: GamePortalConfigPickerProps) {
  const portalTools = availablePortalTools({ slug: slug ?? undefined, features });
  const bentoTools = availableBentoTools({ slug: slug ?? undefined, features });

  if (portalTools.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        Activez d&apos;abord des fonctionnalités sur ce jeu pour personnaliser l&apos;accès rapide et l&apos;atelier Bento.
      </p>
    );
  }

  const primary = value.quickDockPrimary;
  const shortcuts = (value.quickDockShortcuts ?? []).filter(
    (key) => portalTools.includes(key) && key !== primary,
  );
  const spotlights = (value.bentoSpotlights ?? []).filter((key) => bentoTools.includes(key));

  const hasCustom = Boolean(primary || shortcuts.length > 0 || spotlights.length > 0);

  const toggleShortcut = (key: GamePortalToolKey) => {
    if (shortcuts.includes(key)) {
      const next = shortcuts.filter((item) => item !== key);
      onChange({
        ...value,
        quickDockShortcuts: next.length > 0 ? next : undefined,
      });
      return;
    }
    if (shortcuts.length >= MAX_QUICK_DOCK_SHORTCUTS) return;
    onChange({
      ...value,
      quickDockShortcuts: [...shortcuts, key],
    });
  };

  const toggleSpotlight = (key: GameBentoToolKey) => {
    if (spotlights.includes(key)) {
      const next = spotlights.filter((item) => item !== key);
      onChange({
        ...value,
        bentoSpotlights: next.length > 0 ? next : undefined,
      });
      return;
    }
    if (spotlights.length >= MAX_BENTO_SPOTLIGHTS) return;
    onChange({
      ...value,
      bentoSpotlights: [...spotlights, key],
    });
  };

  const shortcutCandidates = portalTools.filter((key) => key !== primary);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground">
          Laissez vide pour conserver la sélection automatique selon les fonctionnalités activées.
        </p>
        {hasCustom && (
          <button
            type="button"
            onClick={() => onChange({})}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <RotateCcw className="size-3.5" aria-hidden />
            Automatique
          </button>
        )}
      </div>

      {/* 1. Action phare du dock */}
      <div className="space-y-1.5">
        <label htmlFor={`${idPrefix}-primary`} className="block text-xs font-medium text-foreground">
          Action phare (Accès rapide)
        </label>
        <select
          id={`${idPrefix}-primary`}
          value={primary ?? ""}
          onChange={(e) => {
            const nextPrimary = (e.target.value || undefined) as GamePortalToolKey | undefined;
            const nextShortcuts = shortcuts.filter((key) => key !== nextPrimary);
            onChange({
              ...value,
              quickDockPrimary: nextPrimary,
              quickDockShortcuts: nextShortcuts.length > 0 ? nextShortcuts : undefined,
            });
          }}
          className={SELECT_CLASS}
        >
          <option value="">Automatique</option>
          {portalTools.map((key) => (
            <option key={key} value={key}>
              {PORTAL_TOOL_LABELS[key]}
            </option>
          ))}
        </select>
      </div>

      {/* 2. Raccourcis secondaires du dock (max 3) */}
      {shortcutCandidates.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">
              Raccourcis rapides (max {MAX_QUICK_DOCK_SHORTCUTS})
            </span>
            <span className="font-mono text-muted-foreground">
              {shortcuts.length > 0 ? `${shortcuts.length}/${MAX_QUICK_DOCK_SHORTCUTS}` : "Auto"}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {shortcutCandidates.map((key) => {
              const Icon = TOOL_ICONS[key];
              const selected = shortcuts.includes(key);
              const disabled = !selected && shortcuts.length >= MAX_QUICK_DOCK_SHORTCUTS;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => toggleShortcut(key)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                    selected
                      ? "border-primary bg-primary text-primary-foreground font-medium"
                      : "border-border bg-background text-foreground hover:bg-muted",
                    disabled && "cursor-not-allowed opacity-40",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden />
                  <span>{PORTAL_TOOL_LABELS[key]}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Cartes vedettes de l'atelier Bento (max 2) */}
      {bentoTools.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-foreground">
              Outils en vedette dans l&apos;atelier Bento (max {MAX_BENTO_SPOTLIGHTS})
            </span>
            <span className="font-mono text-muted-foreground">
              {spotlights.length > 0 ? `${spotlights.length}/${MAX_BENTO_SPOTLIGHTS}` : "Auto"}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {bentoTools.map((key) => {
              const Icon = TOOL_ICONS[key];
              const selected = spotlights.includes(key);
              const disabled = !selected && spotlights.length >= MAX_BENTO_SPOTLIGHTS;
              return (
                <button
                  key={key}
                  type="button"
                  aria-pressed={selected}
                  disabled={disabled}
                  onClick={() => toggleSpotlight(key)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
                    selected
                      ? "border-primary bg-primary text-primary-foreground font-medium"
                      : "border-border bg-background text-foreground hover:bg-muted",
                    disabled && "cursor-not-allowed opacity-40",
                  )}
                >
                  <Icon className="size-3.5 shrink-0" aria-hidden />
                  <span>{PORTAL_TOOL_LABELS[key]}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
