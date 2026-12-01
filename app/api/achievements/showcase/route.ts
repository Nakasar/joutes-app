import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";

import { authenticateApiRequest } from "@/lib/api/authenticate";
import { SHOWCASE_SIZE } from "@/lib/achievements/board";
import { getUserAchievements, setAchievementShowcase } from "@/lib/db/achievements";

/**
 * La vitrine de succès du joueur connecté, pour l'app mobile (le site passe
 * par une action serveur, même règle) : `{ ids: string[] }`, trois succès au
 * plus, seulement des succès gagnés. Une liste vide revient aux plus rares.
 */
export async function PUT(request: Request) {
  const viewer = await authenticateApiRequest(request);
  if (!viewer) return NextResponse.json({ ok: false }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  if (!Array.isArray(body?.ids)) return NextResponse.json({ ok: false, error: "ids attendu" }, { status: 400 });

  const owned = new Set((await getUserAchievements(viewer.userId)).map((unlock) => unlock.achievementId));
  const picked = [
    ...new Set(body.ids.filter((id): id is string => typeof id === "string" && owned.has(id))),
  ].slice(0, SHOWCASE_SIZE);
  await setAchievementShowcase(viewer.userId, picked);

  revalidatePath("/[locale]/users/[userTagOrId]", "page");
  return NextResponse.json({ ok: true, showcaseChoice: picked });
}
