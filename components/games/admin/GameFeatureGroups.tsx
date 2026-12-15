"use client";

import { useState, useTransition } from "react";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import {
  GAME_FEATURES,
  gameFeatureGroups,
  groupState,
  toggleGroup,
  type GameFeatureFlags,
  type GameFeatureGroup,
  type GameFeatureKey,
} from "@/lib/constants/game-features";
import { Switch } from "@/components/ui/switch";
import { useRouter } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { updateGameFeatures } from "@/app/[locale]/(app)/admin/games/actions";

const SWITCH_CLASS = "data-[state=checked]:bg-sky-600 dark:data-[state=checked]:bg-sky-500";

/**
 * Les fonctionnalités d'un jeu, rangées par groupes (`GAME_FEATURE_GROUPS`).
 *
 * L'interrupteur d'un groupe coche tout le groupe d'un coup ; chaque
 * fonctionnalité reste réglable seule, et le groupe affiche alors « 3 sur 4 ».
 * Tout est enregistré aussitôt, comme le reste de l'administration.
 *
 * Deux présentations : `grid`, l'onglet de l'administration, où tout est
 * déplié sur deux colonnes ; `panel`, le panneau de la page du jeu, où chaque
 * groupe se déplie à la demande.
 */
export function GameFeatureGroups({
  gameId,
  gameName,
  initial,
  variant,
}: {
  gameId: string;
  gameName: string;
  initial: GameFeatureFlags;
  variant: "grid" | "panel";
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [features, setFeatures] = useState<GameFeatureFlags>(initial);
  // Une écriture venue d'ailleurs (le type proposé dans l'onglet Apparence,
  // un autre onglet) revient par `initial` après le rafraîchissement : l'écran
  // la reprend, sauf pendant un enregistrement dont il attend la réponse.
  const initialKey = JSON.stringify(initial);
  const [syncedKey, setSyncedKey] = useState(initialKey);
  if (initialKey !== syncedKey && !isPending) {
    setSyncedKey(initialKey);
    setFeatures(initial);
  }
  const groups = gameFeatureGroups();
  // Dans le panneau, on déplie d'emblée les groupes déjà entamés : ce sont
  // ceux qu'on vient régler.
  const [open, setOpen] = useState<Set<string>>(
    () => new Set(groups.filter((group) => groupState(group, initial).state !== "off").map((g) => g.id)),
  );

  const save = (next: GameFeatureFlags, message: string) => {
    const previous = features;
    setFeatures(next);
    startTransition(async () => {
      const result = await updateGameFeatures(gameId, next);
      if (!result.success) {
        // L'écran ne montre que ce qui est enregistré.
        setFeatures(previous);
        toast.error(result.error ?? "Les fonctionnalités n'ont pas pu être enregistrées.");
        return;
      }
      toast.success(message);
      router.refresh();
    });
  };

  const toggleOne = (key: GameFeatureKey, enabled: boolean) =>
    save(
      { ...features, [key]: enabled },
      `${GAME_FEATURES[key].label} ${enabled ? "activé" : "désactivé"} pour ${gameName}.`,
    );

  const toggleWhole = (group: GameFeatureGroup) => {
    const turningOn = groupState(group, features).state !== "on";
    const next = toggleGroup(group, features, groups);
    save(next, `Groupe « ${group.label} » ${turningOn ? "activé" : "désactivé"} pour ${gameName}.`);
    if (turningOn && variant === "panel") setOpen((current) => new Set(current).add(group.id));
  };

  return (
    <div
      className={cn(
        variant === "grid" ? "grid items-start gap-4 lg:grid-cols-2" : "flex flex-col gap-2.5",
      )}
    >
      {groups.map((group) => {
        const { enabled, total, state } = groupState(group, features);
        const expanded = variant === "grid" || open.has(group.id);
        const off = group.features.filter((key) => features[key] !== true);
        const summary =
          state === "partial"
            ? `Tout sauf : ${off.map((key) => GAME_FEATURES[key].label).join(", ")}`
            : variant === "panel" || state === "off"
              ? group.features.map((key) => GAME_FEATURES[key].label).join(", ")
              : "Tout est activé";
        const listId = `feature-group-${variant}-${group.id}`;

        return (
          <section
            key={group.id}
            className={cn("border border-border bg-card", variant === "grid" ? "rounded-2xl" : "rounded-xl")}
          >
            <div className={cn("flex items-center gap-3", variant === "grid" ? "px-5 py-4" : "px-3.5 py-3")}>
              {variant === "panel" ? (
                <button
                  type="button"
                  aria-expanded={expanded}
                  aria-controls={listId}
                  onClick={() =>
                    setOpen((current) => {
                      const next = new Set(current);
                      if (next.has(group.id)) next.delete(group.id);
                      else next.add(group.id);
                      return next;
                    })
                  }
                  className="flex min-w-0 flex-1 items-start gap-1.5 text-left"
                >
                  <ChevronRight
                    className={cn("mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-90")}
                    aria-hidden
                  />
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold text-foreground">{group.label}</span>
                    <span className="block text-xs text-muted-foreground">{summary}</span>
                  </span>
                </button>
              ) : (
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-semibold text-foreground">{group.label}</h3>
                  <p className="text-sm text-muted-foreground">{summary}</p>
                </div>
              )}
              <span
                className={cn(
                  "whitespace-nowrap text-xs font-semibold",
                  state === "off" ? "text-muted-foreground" : "text-sky-700 dark:text-sky-400",
                )}
              >
                {enabled} sur {total}
              </span>
              <Switch
                checked={state === "on"}
                disabled={isPending}
                onCheckedChange={() => toggleWhole(group)}
                aria-label={`${state === "on" ? "Désactiver" : "Activer"} tout le groupe ${group.label}`}
                className={cn(SWITCH_CLASS, state === "partial" && "data-[state=unchecked]:bg-sky-300 dark:data-[state=unchecked]:bg-sky-800")}
              />
            </div>

            {expanded && (
              <ul
                id={listId}
                className={cn("divide-y divide-border border-t border-border", variant === "panel" && "pl-6")}
              >
                {group.features.map((key) => {
                  const id = `feature-${variant}-${group.id}-${key}`;
                  return (
                    <li key={key} className={cn("flex items-center gap-4", variant === "grid" ? "px-5 py-3" : "px-3.5 py-2.5")}>
                      <label htmlFor={id} className="min-w-0 flex-1 cursor-pointer">
                        <span className="block text-sm font-medium text-foreground">{GAME_FEATURES[key].label}</span>
                        <span
                          className={cn(
                            "block text-muted-foreground",
                            variant === "grid" ? "text-sm" : "line-clamp-2 text-xs",
                          )}
                        >
                          {GAME_FEATURES[key].description}
                        </span>
                      </label>
                      <Switch
                        id={id}
                        checked={features[key] === true}
                        disabled={isPending}
                        onCheckedChange={(checked) => toggleOne(key, checked)}
                        className={SWITCH_CLASS}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}
