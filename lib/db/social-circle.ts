import 'server-only';

import { ObjectId } from "mongodb";
import db from "@/lib/mongodb";
import { getPlayGroupsForUser } from "@/lib/db/play-groups";
import type { PlayGroup } from "@/lib/types/PlayGroup";

/**
 * Le cercle d'un joueur : ses amis, ses groupes de jeu et leurs membres.
 *
 * C'est le périmètre de « qui possède », des demandes d'emprunt et des prêts à
 * un joueur Joutes : on ne prête qu'à quelqu'un qu'on connaît, et on ne voit la
 * collection que de gens qu'on connaît.
 */
export type SocialCircle = {
  friendIds: string[];
  groups: PlayGroup[];
  /** Membres de mes groupes qui ne sont pas mes amis (ni moi). */
  memberIds: string[];
  /** Pour chaque membre d'un de mes groupes : les noms des groupes partagés. */
  groupsByMember: Map<string, string[]>;
};

export async function getSocialCircle(userId: string): Promise<SocialCircle> {
  const [me, groups] = await Promise.all([
    ObjectId.isValid(userId)
      ? db.collection("user").findOne({ _id: new ObjectId(userId) }, { projection: { friends: 1 } })
      : Promise.resolve(null),
    getPlayGroupsForUser(userId),
  ]);

  const friendIds = ((me?.friends as string[] | undefined) ?? []).filter((id) => id !== userId);
  const friends = new Set(friendIds);
  const groupsByMember = new Map<string, string[]>();
  for (const group of groups) {
    for (const member of group.members) {
      if (member.userId === userId) continue;
      groupsByMember.set(member.userId, [...(groupsByMember.get(member.userId) ?? []), group.name]);
    }
  }

  return {
    friendIds,
    groups,
    memberIds: [...groupsByMember.keys()].filter((id) => !friends.has(id)),
    groupsByMember,
  };
}

/** Vrai si les deux joueurs sont amis ou partagent un groupe de jeu. */
export async function areConnected(userId: string, otherUserId: string): Promise<boolean> {
  if (userId === otherUserId || !ObjectId.isValid(userId)) return false;
  const [friend, group] = await Promise.all([
    db.collection("user").findOne({ _id: new ObjectId(userId), friends: otherUserId }, { projection: { _id: 1 } }),
    db.collection("playGroups").findOne(
      { "members.userId": { $all: [userId, otherUserId] } },
      { projection: { _id: 1 } }
    ),
  ]);
  return Boolean(friend || group);
}

/** Le joueur est-il membre de ce groupe ? */
export async function isGroupMember(playGroupId: string, userId: string): Promise<boolean> {
  if (!ObjectId.isValid(playGroupId)) return false;
  const group = await db
    .collection("playGroups")
    .findOne({ id: playGroupId, "members.userId": userId }, { projection: { _id: 1 } });
  return Boolean(group);
}
