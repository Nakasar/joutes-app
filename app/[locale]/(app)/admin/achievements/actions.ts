"use server";

import { revalidatePath } from "next/cache";

import type { AchievementInput } from "@/lib/achievements/admin-input.ts";
import { createAchievementFromInput, updateAchievementFromInput } from "@/lib/admin/achievements.ts";
import { deleteAchievement } from "@/lib/db/achievements.ts";
import { requireAdmin } from "@/lib/middleware/admin.ts";

/**
 * Les écritures de l'administration des succès. La saisie est relue par
 * `readAchievementInput` (via `lib/admin/achievements.ts`), la même règle que
 * les outils MCP : un succès automatique porte une mesure et des paliers, un
 * succès manuel un rang.
 */

type Result = { success: true; id: string } | { success: false; error: string };

export async function createAchievementAction(input: AchievementInput): Promise<Result> {
  await requireAdmin();
  try {
    const result = await createAchievementFromInput(input);
    return result.ok ? { success: true, id: result.achievement.id } : { success: false, error: result.error };
  } catch (error) {
    console.error("Error creating achievement:", error);
    return { success: false, error: "Le succès n'a pas pu être créé." };
  }
}

export async function updateAchievementAction(id: string, input: AchievementInput): Promise<Result> {
  await requireAdmin();
  try {
    const result = await updateAchievementFromInput(id, input);
    return result.ok ? { success: true, id } : { success: false, error: result.error };
  } catch (error) {
    console.error("Error updating achievement:", error);
    return { success: false, error: "Le succès n'a pas pu être enregistré." };
  }
}

export async function deleteAchievementAction(id: string) {
  await requireAdmin();
  try {
    await deleteAchievement(id);
    revalidatePath("/admin/achievements");
    return { success: true };
  } catch (error) {
    console.error("Error deleting achievement:", error);
    return { success: false, error: "Failed to delete achievement" };
  }
}
