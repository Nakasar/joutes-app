import "server-only";

import { cache } from "react";

import {
  countAccounts,
  countRankHolders,
  getAchievementShowcase,
  getAllAchievements,
  getProgress,
  getUserAchievements,
} from "@/lib/db/achievements";
import { hidesCollection } from "@/lib/db/social-circle";
import { readsCollection } from "@/lib/users/collection-privacy";
import { buildBoard, showcaseOf, type Board, type BoardEntry, type BoardViewer } from "./board";

/**
 * Le tableau des succès d'un compte, lu en base. La règle est dans `board.ts`.
 *
 * La rareté (comptes par rang) se lit une fois par rendu : `cache` la partage
 * entre l'onglet, la vitrine et l'en-tête d'un même profil.
 */
const readRarity = cache(async () => {
  const [holders, accounts] = await Promise.all([countRankHolders(), countAccounts()]);
  return { holders, accounts };
});

export const readAchievementBoard = cache(async (userId: string, viewer: BoardViewer): Promise<Board> => {
  const [all, unlocks, progress, rarity, hidden] = await Promise.all([
    getAllAchievements(),
    getUserAchievements(userId),
    viewer === "owner" ? getProgress(userId) : Promise.resolve([]),
    readRarity(),
    viewer === "visitor" ? hidesCollection(userId) : Promise.resolve(false),
  ]);
  // Une collection cachée cache aussi les succès qu'on y lit
  // (`lib/users/collection-privacy.ts`) : la Renommée se compte sans eux.
  const achievements = hidden ? all.filter((achievement) => !readsCollection(achievement)) : all;
  return buildBoard({ achievements, unlocks, progress, ...rarity, viewer, now: new Date() });
});

/** Le tableau vu par un visiteur, et la vitrine de trois succès de son profil. */
export const readAchievementShowcase = cache(
  async (userId: string): Promise<{ board: Board; showcase: BoardEntry[]; chosen: string[] }> => {
    const [board, chosen] = await Promise.all([readAchievementBoard(userId, "visitor"), getAchievementShowcase(userId)]);
    return { board, showcase: showcaseOf(board, chosen), chosen };
  },
);
