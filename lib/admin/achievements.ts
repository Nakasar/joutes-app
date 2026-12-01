import "server-only";

import { revalidatePath } from "next/cache";
import { readAchievementInput, type AchievementInput } from "@/lib/achievements/admin-input.ts";
import type { AchievementRank } from "@/lib/achievements/model.ts";
import {
  createAchievement,
  getAchievementById,
  getAchievementByKey,
  revokeAchievementById,
  unlockAchievementById,
  updateAchievement,
  type UnlockOutcome,
} from "@/lib/db/achievements.ts";
import type { Achievement } from "@/lib/types/Achievement";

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

export async function grantAchievementAs(
  userId: string,
  achievementId: string,
  options: { rank?: AchievementRank; scope?: string; scopeLabel?: string } = {},
): Promise<UnlockOutcome> {
  const outcome = await unlockAchievementById(userId, achievementId, options);
  if (outcome === "unlocked") revalidateUserProfile();
  return outcome;
}

/** Retire un succès — ou un statut, qui n'en est qu'une variété. `false` : le compte ne l'avait pas. */
export async function revokeAchievementAs(userId: string, achievementId: string, rank?: AchievementRank): Promise<boolean> {
  const revoked = await revokeAchievementById(userId, achievementId, rank);
  if (revoked) revalidateUserProfile();
  return revoked;
}

function revalidateAchievements() {
  revalidatePath("/admin/achievements");
  revalidatePath("/[locale]/account", "page");
  revalidatePath("/[locale]/users/[userTagOrId]", "page");
}

/**
 * Crée un succès depuis une saisie de l'administration (formulaire ou MCP).
 * Sans clé donnée, la clé est `manual.<id>`.
 */
export async function createAchievementFromInput(
  input: AchievementInput,
): Promise<{ ok: true; achievement: Achievement } | { ok: false; error: string }> {
  const read = readAchievementInput(input);
  if (!read.ok) return read;
  if (read.key && (await getAchievementByKey(read.key))) {
    return { ok: false, error: `La clé « ${read.key} » est déjà prise.` };
  }
  const created = await createAchievement({
    ...(read.write.set as Omit<Achievement, "id">),
    ...(read.key ? { key: read.key } : {}),
  });
  if (!read.key) await updateAchievement(created.id, { key: `manual.${created.id}` });
  revalidateAchievements();
  return { ok: true, achievement: { ...created, key: read.key ?? `manual.${created.id}` } };
}

/** Modifie un succès : les champs absents gardent leur valeur. */
export async function updateAchievementFromInput(
  id: string,
  input: AchievementInput,
): Promise<{ ok: true; achievement: Achievement; changed: string[] } | { ok: false; error: string }> {
  const existing = await getAchievementById(id);
  if (!existing) return { ok: false, error: "Succès introuvable." };
  const read = readAchievementInput(input, existing);
  if (!read.ok) return read;
  await updateAchievement(id, read.write.set, read.write.unset);
  revalidateAchievements();
  const changed = Object.keys(input).filter((field) => input[field as keyof AchievementInput] !== undefined);
  return { ok: true, achievement: { ...existing, ...read.write.set }, changed };
}
