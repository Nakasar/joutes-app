"use server";

import { requireAdmin } from "@/lib/middleware/admin.ts";
import type { GameTournamentDefaultsInput } from "@/lib/schemas/game.schema.ts";
import { updateGameTournamentDefaultsAs } from "@/lib/admin/tournaments.ts";

/** Voir `updateGameTournamentDefaultsAs` (`lib/admin/tournaments.ts`). */
export async function updateGameTournamentDefaults(id: string, defaults: GameTournamentDefaultsInput) {
  try {
    await requireAdmin();
  } catch {
    return { success: false, error: "Accès non autorisé" };
  }
  return updateGameTournamentDefaultsAs(id, defaults);
}
