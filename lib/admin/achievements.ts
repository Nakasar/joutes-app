import "server-only";

import { revalidatePath } from "next/cache";
import { revokeAchievementById, unlockAchievementById, type UnlockOutcome } from "@/lib/db/achievements.ts";

/*
 * Accorder ou retirer un succès à un compte, sans la porte.
 *
 * Partagé par les actions de la page de profil et par les outils MCP
 * d'administration : qui appelle ces fonctions a déjà vérifié que l'appelant est
 * administrateur.
 */

/**
 * Les pages qui montrent les succès d'un compte.
 *
 * La route du profil est `/[locale]/users/[userTagOrId]`, et on y arrive presque
 * toujours par le pseudonyme : c'est le motif de route qu'on invalide, pas
 * `/users/<id>`. Le `[locale]` désigne la structure des routes, pas l'URL.
 */
export function revalidateUserProfile() {
  revalidatePath("/[locale]/users/[userTagOrId]", "page");
  revalidatePath("/account/achievements");
  revalidatePath("/account/subscription");
}

export async function grantAchievementAs(userId: string, achievementId: string): Promise<UnlockOutcome> {
  const outcome = await unlockAchievementById(userId, achievementId);
  if (outcome === "unlocked") revalidateUserProfile();
  return outcome;
}

/** Retire un succès — ou un statut, qui n'en est qu'une variété. `false` : le compte ne l'avait pas. */
export async function revokeAchievementAs(userId: string, achievementId: string): Promise<boolean> {
  const revoked = await revokeAchievementById(userId, achievementId);
  if (revoked) revalidateUserProfile();
  return revoked;
}
