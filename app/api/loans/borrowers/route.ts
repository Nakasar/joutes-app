import { NextRequest, NextResponse } from "next/server";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { getSocialCircle } from "@/lib/db/social-circle";
import { getUsersByIds } from "@/lib/db/users";
import { getPlayGroupByIdAndUser } from "@/lib/db/play-groups";

/**
 * Les joueurs à qui je peux prêter : mes amis et les membres de mes groupes.
 * `q` filtre sur le pseudo ; vingt réponses au plus. Avec `playGroupId` (un
 * exemplaire du groupe) : les membres du groupe, soi compris.
 */
export async function GET(request: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session?.user?.id) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });

  const q = (request.nextUrl.searchParams.get("q") ?? "").trim().toLowerCase();
  const playGroupId = request.nextUrl.searchParams.get("playGroupId");
  if (playGroupId) {
    const group = await getPlayGroupByIdAndUser(playGroupId, session.user.id);
    if (!group) return NextResponse.json({ error: "Groupe introuvable" }, { status: 404 });
    const members = await getUsersByIds(group.members.map((member) => member.userId));
    const people = members
      .map((user) => ({
        id: user.id,
        name: user.displayName || user.username,
        avatar: user.avatar || undefined,
        relation: "member" as const,
        groups: [group.name],
      }))
      .filter((person) => !q || person.name.toLowerCase().includes(q))
      .sort((a, b) => Number(b.id === session.user.id) - Number(a.id === session.user.id) || a.name.localeCompare(b.name, "fr"))
      .slice(0, 20);
    return NextResponse.json({ people });
  }
  const circle = await getSocialCircle(session.user.id);
  const friends = new Set(circle.friendIds);
  const users = await getUsersByIds([...circle.friendIds, ...circle.memberIds]);

  const people = users
    .map((user) => ({
      id: user.id,
      name: user.displayName || user.username,
      avatar: user.avatar || undefined,
      relation: friends.has(user.id) ? ("friend" as const) : ("member" as const),
      groups: circle.groupsByMember.get(user.id) ?? [],
    }))
    .filter((person) => !q || person.name.toLowerCase().includes(q))
    .sort((a, b) => Number(b.relation === "friend") - Number(a.relation === "friend") || a.name.localeCompare(b.name, "fr"))
    .slice(0, 20);

  return NextResponse.json({ people });
}
