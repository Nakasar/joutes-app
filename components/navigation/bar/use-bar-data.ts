"use client";

import { useCallback, useEffect, useState } from "react";

import { GAMES_CHANGED_EVENT } from "@/lib/games/games-changed";
import type { NavGame } from "@/lib/games/nav-menu";
import type { PlayGroup } from "@/lib/types/PlayGroup";

export type BarPlayGroup = Pick<PlayGroup, "id" | "name" | "options">;

/** Le panneau « Social » est un raccourci : au-delà, « Tous mes groupes ». */
const MAX_PLAY_GROUPS = 3;

/** Les groupes de jeu et les jeux de la personne connectée ; vide pour un visiteur. */
export function useBarData(userId: string | undefined) {
  const [playGroups, setPlayGroups] = useState<BarPlayGroup[]>([]);
  const [followedGames, setFollowedGames] = useState<NavGame[]>([]);
  const [favoriteGameIds, setFavoriteGameIds] = useState<string[]>([]);

  useEffect(() => {
    if (!userId) {
      setPlayGroups([]);
      return;
    }

    const controller = new AbortController();
    fetch("/api/play-groups", { signal: controller.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!controller.signal.aborted && Array.isArray(data?.groups)) {
          setPlayGroups(data.groups.slice(0, MAX_PLAY_GROUPS));
        }
      })
      .catch(() => {});
    return () => controller.abort();
  }, [userId]);

  const loadGames = useCallback(
    (signal?: AbortSignal) => {
      if (!userId) {
        setFollowedGames([]);
        setFavoriteGameIds([]);
        return;
      }

      fetch("/api/users/me/games", { signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((data) => {
          if (signal?.aborted || !Array.isArray(data?.games)) return;
          setFollowedGames(data.games);
          setFavoriteGameIds(Array.isArray(data.favoriteGameIds) ? data.favoriteGameIds : []);
        })
        .catch(() => {});
    },
    [userId],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadGames(controller.signal);
    return () => controller.abort();
  }, [loadGames]);

  // Suivre un jeu, le mettre en favori : cela se fait ailleurs (fiche du jeu,
  // page du compte) et l'en-tête, composant client, ne serait pas rejoué par
  // `router.refresh()`. Il se remet donc à jour au signal.
  useEffect(() => {
    const reload = () => loadGames();
    window.addEventListener(GAMES_CHANGED_EVENT, reload);
    return () => window.removeEventListener(GAMES_CHANGED_EVENT, reload);
  }, [loadGames]);

  return { playGroups, followedGames, favoriteGameIds };
}
