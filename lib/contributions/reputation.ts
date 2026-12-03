/**
 * La Réputation et les rangs de contributeur.
 *
 * Module pur, sans base : les écrans, le service des propositions et les tests
 * en dépendent. La Réputation est la monnaie des contributions, distincte de la
 * Renommée des succès (`lib/achievements/model.ts`) : les deux ne se mélangent
 * jamais. Elle est **globale**, pas par jeu (décision du 2026-12-02 : la
 * communauté est encore petite, un rang par jeu viderait les files de relecture).
 *
 * Les paliers ont été validés avec la refonte des succès (2026-12-01) ; les
 * droits de relecture qui s'y attachent, avec le modèle des contributions
 * (issue #461, 2026-12-02).
 */

export const CONTRIBUTOR_RANKS = ["page", "squire", "knight", "banneret", "herald", "constable"] as const;
export type ContributorRank = (typeof CONTRIBUTOR_RANKS)[number];

export function isContributorRank(value: unknown): value is ContributorRank {
  return typeof value === "string" && (CONTRIBUTOR_RANKS as readonly string[]).includes(value);
}

/** La Réputation qu'il faut avoir pour porter chaque rang. */
export const RANK_THRESHOLDS: Record<ContributorRank, number> = {
  page: 0,
  squire: 50,
  knight: 200,
  banneret: 600,
  herald: 1_500,
  constable: 4_000,
};

/** Noms français des rangs, pour l'administration (le reste du site les traduit). */
export const RANK_LABELS_FR: Record<ContributorRank, string> = {
  page: "Page",
  squire: "Écuyer",
  knight: "Chevalier",
  banneret: "Banneret",
  herald: "Héraut",
  constable: "Connétable",
};

/** Le niveau affiché : 1 pour Page, 6 pour Connétable. */
export function rankLevel(rank: ContributorRank): number {
  return CONTRIBUTOR_RANKS.indexOf(rank) + 1;
}

export function rankAtLeast(rank: ContributorRank, minimum: ContributorRank): boolean {
  return CONTRIBUTOR_RANKS.indexOf(rank) >= CONTRIBUTOR_RANKS.indexOf(minimum);
}

/** Le rang que donne une Réputation. Une Réputation négative (sanction) reste Page. */
export function rankOf(reputation: number): ContributorRank {
  let reached: ContributorRank = "page";
  for (const rank of CONTRIBUTOR_RANKS) {
    if (reputation >= RANK_THRESHOLDS[rank]) reached = rank;
  }
  return reached;
}

export type RankProgress = {
  rank: ContributorRank;
  next: ContributorRank | null;
  /** Réputation qui manque pour le rang suivant ; 0 au dernier rang. */
  toNext: number;
  /** Avancée vers le rang suivant, de 0 à 1 (1 au dernier rang). */
  ratio: number;
};

export function rankProgress(reputation: number): RankProgress {
  const rank = rankOf(reputation);
  const index = CONTRIBUTOR_RANKS.indexOf(rank);
  const next = CONTRIBUTOR_RANKS[index + 1] ?? null;
  if (!next) {
    return { rank, next: null, toNext: 0, ratio: 1 };
  }
  const from = RANK_THRESHOLDS[rank];
  const to = RANK_THRESHOLDS[next];
  const clamped = Math.max(reputation, from);
  return { rank, next, toNext: to - clamped, ratio: (clamped - from) / (to - from) };
}

/** Une proposition est publiée quand les avis favorables pèsent autant, refusée quand les contraires pèsent autant. */
export const DECISION_THRESHOLD = 3;

/**
 * Le poids d'un avis selon le rang de son auteur : Écuyer 1, Chevalier 2,
 * Banneret et au-delà 3 (il tranche donc seul). Un Page ne relit pas.
 * Un admin n'a pas de poids : sa décision s'applique telle quelle.
 */
export function reviewWeight(rank: ContributorRank): 0 | 1 | 2 | 3 {
  switch (rank) {
    case "page":
      return 0;
    case "squire":
      return 1;
    case "knight":
      return 2;
    default:
      return 3;
  }
}

/**
 * Ce qu'un relecteur peut faire. Un modérateur sans Réputation qui porte la
 * permission `contributions:review` relit comme un Banneret (`REVIEWER_PERMISSION_RANK`).
 */
export type ReviewerRights = {
  /** Voit la file et donne un avis. */
  review: boolean;
  weight: 0 | 1 | 2 | 3;
  /** Renvoie une proposition à son auteur avec des modifications à faire. */
  requestChanges: boolean;
  /** Annule une publication (et retire ses points). */
  revert: boolean;
  /** Décide seul et sans seuil : un admin. */
  admin: boolean;
};

export const REVIEWER_PERMISSION = "contributions:review";
export const REVIEWER_PERMISSION_RANK: ContributorRank = "banneret";

export function reviewerRights(rank: ContributorRank, { admin = false }: { admin?: boolean } = {}): ReviewerRights {
  if (admin) {
    return { review: true, weight: 3, requestChanges: true, revert: true, admin: true };
  }
  const weight = reviewWeight(rank);
  return {
    review: weight > 0,
    weight,
    requestChanges: rankAtLeast(rank, "knight"),
    revert: rankAtLeast(rank, "herald"),
    admin: false,
  };
}

/** Le rang effectif d'un relecteur : le meilleur de sa Réputation et de sa permission. */
export function effectiveReviewerRank(reputation: number, hasReviewerPermission: boolean): ContributorRank {
  const rank = rankOf(reputation);
  if (hasReviewerPermission && !rankAtLeast(rank, REVIEWER_PERMISSION_RANK)) {
    return REVIEWER_PERMISSION_RANK;
  }
  return rank;
}

/** Propositions en attente au plus, par auteur : un Page en a moins. */
export function maxOpenProposals(rank: ContributorRank): number {
  return rank === "page" ? 20 : 50;
}

/** Relire rapporte +1 par avis confirmé par la décision finale, 10 par jour au plus. */
export const REVIEW_REWARD = 1;
export const REVIEW_REWARD_DAILY_CAP = 10;

/* ------------------------------------------------------------------ */
/* Confiance                                                           */
/* ------------------------------------------------------------------ */

export const TRUST_MIN_RANK: ContributorRank = "knight";
export const TRUST_MIN_ACCOUNT_DAYS = 90;
/** Le taux se lit sur les dernières propositions décidées. */
export const TRUST_WINDOW = 20;
export const TRUST_MIN_RATE = 0.9;
/** Deux refus ou annulations sur la période font perdre la confiance. */
export const TRUST_LOSS_COUNT = 2;
export const TRUST_LOSS_DAYS = 30;

const DAY_MS = 86_400_000;

export type TrustInput = {
  reputation: number;
  accountCreatedAt: Date | null;
  /** Les dernières propositions décidées, de la plus récente à la plus ancienne : vrai = publiée. */
  lastDecided: boolean[];
  /** Refus et annulations des `TRUST_LOSS_DAYS` derniers jours (hors délai dépassé). */
  recentFailures: number;
  /** Un admin a retiré la confiance : elle ne revient pas d'elle-même. */
  revokedByAdmin: boolean;
  now: Date;
};

export type TrustStatus = {
  trusted: boolean;
  checks: {
    rank: boolean;
    accountAge: boolean;
    /** Part des dernières propositions publiées, de 0 à 1 ; `null` sans proposition décidée. */
    rate: number | null;
    rateOk: boolean;
    recentFailuresOk: boolean;
    revokedByAdmin: boolean;
  };
};

/**
 * Un joueur est en confiance quand il est Chevalier, que son compte a 90 jours
 * et qu'au moins 90 % de ses 20 dernières propositions ont été publiées. La
 * confiance tombe après 2 refus ou annulations en 30 jours, ou sur décision
 * d'un admin ; elle revient d'elle-même quand les conditions sont de nouveau
 * réunies, sauf si un admin l'a retirée.
 */
export function trustStatus(input: TrustInput): TrustStatus {
  const window = input.lastDecided.slice(0, TRUST_WINDOW);
  const rate = window.length > 0 ? window.filter(Boolean).length / window.length : null;
  const checks = {
    rank: rankAtLeast(rankOf(input.reputation), TRUST_MIN_RANK),
    accountAge:
      input.accountCreatedAt !== null &&
      input.now.getTime() - input.accountCreatedAt.getTime() >= TRUST_MIN_ACCOUNT_DAYS * DAY_MS,
    rate,
    rateOk: rate !== null && rate >= TRUST_MIN_RATE,
    recentFailuresOk: input.recentFailures < TRUST_LOSS_COUNT,
    revokedByAdmin: input.revokedByAdmin,
  };
  return {
    trusted: checks.rank && checks.accountAge && checks.rateOk && checks.recentFailuresOk && !checks.revokedByAdmin,
    checks,
  };
}
