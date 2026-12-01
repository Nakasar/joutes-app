import { NextResponse } from "next/server";
import { authenticateApiRequest } from "@/lib/api/authenticate";
import { findUserByParam } from "@/lib/api/users";
import { readAchievementBoard, readAchievementShowcase } from "@/lib/achievements/board-data";
import { getAchievementShowcase } from "@/lib/db/achievements";

type Params = Promise<{ userTagOrId: string }>;

/**
 * Les succès d'un joueur.
 *
 * - `board` : le tableau (`lib/achievements/board.ts`). Le joueur lui-même y
 *   trouve tout le catalogue, sa progression et ses succès secrets sans leur
 *   nom ; un autre lecteur n'y trouve que ce qui est gagné.
 * - `showcase` : les trois succès mis en avant sur le profil.
 * - `achievements` : la forme d'avant la refonte, pour les versions de l'app
 *   mobile qui la lisent encore. Elle ne porte plus que des succès visibles :
 *   la liste entière trahissait les succès cachés.
 *
 * Un profil privé ne rend rien à un autre que son propriétaire — c'est déjà la
 * règle de `GET /users/{tag}`.
 */
export async function GET(request: Request, { params }: { params: Params }) {
  const { userTagOrId } = await params;

  try {
    const user = await findUserByParam(userTagOrId);
    if (!user) {
      return NextResponse.json({ error: "Utilisateur introuvable" }, { status: 404 });
    }

    const viewer = await authenticateApiRequest(request);
    const isOwner = viewer?.userId === user.id;

    if (!user.isPublicProfile && !isOwner) {
      return NextResponse.json({ achievements: [], unlocked: 0, total: 0, points: 0, board: null, showcase: [] });
    }

    const [{ board: visitorBoard, showcase }, ownerBoard, chosen] = await Promise.all([
      readAchievementShowcase(user.id),
      isOwner ? readAchievementBoard(user.id, "owner") : Promise.resolve(null),
      isOwner ? getAchievementShowcase(user.id) : Promise.resolve([]),
    ]);
    const board = ownerBoard ?? visitorBoard;

    const achievements = board.entries
      .filter((entry) => !entry.secret)
      .map((entry) => ({
        id: entry.id,
        name: entry.name,
        description: entry.description,
        icon: entry.icon,
        iconImage: entry.iconImage,
        points: entry.points || entry.tiers[0]?.points || 0,
        category: entry.family,
        unlockedAt: entry.firstUnlockedAt,
      }));

    return NextResponse.json({
      achievements,
      unlocked: board.unlocked,
      total: board.total,
      points: board.renown,
      board,
      showcase,
      ...(isOwner ? { showcaseChoice: chosen } : {}),
    });
  } catch (error) {
    console.error("Error fetching user achievements:", error);
    return NextResponse.json({ error: "Erreur serveur" }, { status: 500 });
  }
}
