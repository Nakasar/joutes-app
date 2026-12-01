import { NextResponse } from "next/server";

import { authenticateApiRequest } from "@/lib/api/authenticate";
import { refreshTimedAchievements } from "@/lib/achievements/engine";
import { familyOf, ACHIEVEMENT_FAMILIES, DEFAULT_RANK, isMajorRank } from "@/lib/achievements/model";
import { getAllAchievements, getUnseenUnlocks, markUnlocksSeen } from "@/lib/db/achievements";

/**
 * Les déblocages pas encore annoncés au joueur connecté : le site (toast, ou
 * célébration pour l'or et le légendaire) et l'app mobile les lisent en
 * naviguant, puis les marquent vus.
 *
 * C'est aussi là que se relisent, au plus toutes les six heures, les mesures
 * qui avancent sans action du joueur (un évènement passé, l'ancienneté) : la
 * navigation est le seul moment où l'on sait qu'il est là.
 */
export async function GET(request: Request) {
  const viewer = await authenticateApiRequest(request);
  if (!viewer) return NextResponse.json({ unlocks: [] }, { status: 401 });

  try {
    await refreshTimedAchievements(viewer.userId).catch((error) => {
      console.error("[succès] relecture périodique impossible", error);
    });

    const unseen = await getUnseenUnlocks(viewer.userId, 10);
    if (unseen.length === 0) return NextResponse.json({ unlocks: [] });

    const catalogue = new Map((await getAllAchievements()).map((achievement) => [achievement.id, achievement]));
    const unlocks = unseen.flatMap((unlock) => {
      const achievement = catalogue.get(unlock.achievementId);
      if (!achievement) return [];
      const family = familyOf(achievement);
      const rank = unlock.rank ?? achievement.rank ?? DEFAULT_RANK;
      return [
        {
          id: unlock.id,
          achievementId: achievement.id,
          name: achievement.name,
          description: achievement.description,
          emblem: achievement.emblem,
          icon: achievement.icon,
          iconImage: achievement.iconImage,
          family,
          color: family === "season" && achievement.season?.month === 12 ? "#a3202f" : ACHIEVEMENT_FAMILIES[family].color,
          rank,
          major: isMajorRank(rank),
          points: unlock.points ?? achievement.points ?? 0,
          scopeLabel: unlock.scopeLabel,
          unlockedAt: unlock.unlockedAt,
        },
      ];
    });

    return NextResponse.json({ unlocks });
  } catch (error) {
    console.error("Error reading unseen achievements:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}

/** Marque des déblocages comme annoncés : `{ ids: string[] }`. */
export async function POST(request: Request) {
  const viewer = await authenticateApiRequest(request);
  if (!viewer) return NextResponse.json({ ok: false }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { ids?: unknown } | null;
  const ids = Array.isArray(body?.ids) ? body.ids.filter((id): id is string => typeof id === "string").slice(0, 50) : [];
  await markUnlocksSeen(viewer.userId, ids);
  return NextResponse.json({ ok: true });
}
