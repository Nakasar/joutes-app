"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { locales } from "@/i18n/config.ts";
import { auth } from "@/lib/auth.ts";
import { SHOWCASE_SIZE } from "@/lib/achievements/board.ts";
import { getUserAchievements, setAchievementShowcase } from "@/lib/db/achievements.ts";

/**
 * Enregistre la vitrine de succès d'un profil : trois succès au plus, et
 * seulement des succès que le compte a gagnés. Une liste vide revient à la
 * règle par défaut (les plus rares).
 */
export async function saveAchievementShowcaseAction(ids: string[]): Promise<{ ok: boolean }> {
  const session = await auth.api.getSession({ headers: await headers() });
  const userId = session?.user?.id;
  if (!userId || !Array.isArray(ids)) return { ok: false };

  const owned = new Set((await getUserAchievements(userId)).map((unlock) => unlock.achievementId));
  const picked = [...new Set(ids.filter((id) => typeof id === "string" && owned.has(id)))].slice(0, SHOWCASE_SIZE);
  await setAchievementShowcase(userId, picked);

  for (const locale of locales) revalidatePath(`/${locale}/account`);
  revalidatePath("/[locale]/users/[userTagOrId]", "page");
  return { ok: true };
}
