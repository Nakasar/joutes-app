import "server-only";

import { getGameSummariesByIds } from "@/lib/db/games";
import { getAdminUserSummaries } from "@/lib/db/users";
import { getContributors, type ProposalDoc, type ReviewDoc } from "@/lib/db/contribution-proposals";
import { adminUserProfilePath, adminUserTag } from "@/lib/users/admin-search";
import type { ProposalChanges, ProposalKind, ProposalStatus, RejectReason, ReviewVerdict } from "./proposals";
import { rankOf, type ContributorRank } from "./reputation";

/*
 * Ce que les écrans reçoivent d'une proposition : des valeurs simples, prêtes
 * à traverser la frontière du serveur (dates en ISO, identifiants en texte),
 * avec le nom du jeu et, pour les relecteurs, le pseudo et le rang de l'auteur.
 */

export type ProposalView = {
  id: string;
  kind: ProposalKind;
  status: ProposalStatus;
  game: { id: string; name: string; slug: string };
  targetName: string;
  productId?: string;
  cardId?: string;
  lang?: string;
  errataId?: string;
  changes: ProposalChanges;
  source: string;
  message?: string;
  score: { for: number; against: number };
  disputed: boolean;
  waitingKnight: boolean;
  direct: boolean;
  points?: number;
  createdAt: string;
  lastActivityAt: string;
  publishedAt?: string;
  decision?: {
    at: string;
    reason?: RejectReason;
    message?: string;
    dueAt?: string;
    byAdmin: boolean;
  };
  revertSkipped?: string[];
  authorId: string;
};

export type PersonView = {
  id: string;
  tag: string;
  name: string;
  avatar?: string;
  profilePath: string;
  rank: ContributorRank;
  reputation: number;
  published: number;
};

export type ReviewView = {
  id: string;
  verdict: ReviewVerdict;
  weight: number;
  rank: ContributorRank;
  admin: boolean;
  reason?: RejectReason;
  message?: string;
  createdAt: string;
  reviewer?: PersonView;
};

export async function toProposalViews(docs: ProposalDoc[]): Promise<ProposalView[]> {
  const games = await getGameSummariesByIds([...new Set(docs.map((doc) => doc.gameId.toHexString()))]);
  const byId = new Map(games.map((game) => [game.id, game]));
  return docs.map((doc) => {
    const game = byId.get(doc.gameId.toHexString());
    return {
      id: doc._id.toHexString(),
      kind: doc.kind,
      status: doc.status,
      game: { id: doc.gameId.toHexString(), name: game?.name ?? "—", slug: game?.slug ?? doc.gameId.toHexString() },
      targetName: doc.target.name,
      productId: doc.target.productId,
      cardId: doc.target.cardId,
      lang: doc.target.lang,
      errataId: doc.target.errataId,
      changes: doc.changes,
      source: doc.source,
      message: doc.message,
      score: doc.score,
      disputed: Boolean(doc.disputed),
      waitingKnight: Boolean(doc.waitingKnight),
      direct: Boolean(doc.direct),
      points: doc.points,
      createdAt: doc.createdAt.toISOString(),
      lastActivityAt: doc.lastActivityAt.toISOString(),
      publishedAt: doc.publishedAt?.toISOString(),
      decision: doc.decision
        ? {
            at: doc.decision.at.toISOString(),
            reason: doc.decision.reason,
            message: doc.decision.message,
            dueAt: doc.decision.dueAt?.toISOString(),
            byAdmin: Boolean(doc.decision.byAdmin),
          }
        : undefined,
      revertSkipped: doc.revertSkipped,
      authorId: doc.authorId,
    };
  });
}

/** Le pseudo, l'avatar et le rang de chaque personne, pour les files de relecture. */
export async function getPeople(userIds: string[]): Promise<Map<string, PersonView>> {
  const ids = [...new Set(userIds.filter(Boolean))];
  const [users, contributors] = await Promise.all([getAdminUserSummaries(ids), getContributors(ids)]);
  const people = new Map<string, PersonView>();
  for (const id of ids) {
    const user = users.get(id);
    if (!user) continue;
    const contributor = contributors.get(id);
    const reputation = contributor?.reputation ?? 0;
    people.set(id, {
      id,
      tag: adminUserTag(user),
      name: user.displayName || user.username || id,
      avatar: user.avatar,
      profilePath: adminUserProfilePath(user),
      rank: rankOf(reputation),
      reputation,
      published: contributor?.published ?? 0,
    });
  }
  return people;
}

export function toReviewViews(reviews: ReviewDoc[], people: Map<string, PersonView>): ReviewView[] {
  return reviews.map((review) => ({
    id: review._id.toHexString(),
    verdict: review.verdict,
    weight: review.weight,
    rank: review.rank,
    admin: Boolean(review.admin),
    reason: review.reason,
    message: review.message,
    createdAt: review.createdAt.toISOString(),
    reviewer: people.get(review.reviewerId),
  }));
}
