import { RPG_ATTRIBUTES, RPG_CATEGORIES } from "@/lib/constants/rpg-products";

/**
 * Suivi personnel d'un livre de jeu de rôle (issue #460) : où j'en suis, mes
 * parties, mes notes.
 *
 * Le suivi porte sur le **titre** (`work`), pas sur une impression : la VF et
 * la VO d'un scénario partagent le même. Il n'exige pas de posséder le livre —
 * on a pu jouer le scénario chez un ami.
 *
 * Ce module ne touche pas à la base : il tranche les règles (statut déduit
 * d'une partie, moyennes de la communauté), que `lib/db/product-tracking.ts`
 * applique.
 */

/**
 * Échelle unique, comme l'état de peinture. L'absence de suivi vaut « pas
 * commencé ». « Joué » se dit « Lu » pour un livre qui n'est pas une aventure.
 */
export const TRACKING_STATUSES = ["toPlay", "inProgress", "done", "abandoned"] as const;
export type TrackingStatus = (typeof TRACKING_STATUSES)[number];

/** Le filtre « Mon suivi » du catalogue : un statut, ou « sans suivi ». */
export const TRACKING_FILTERS = [...TRACKING_STATUSES, "none"] as const;
export type TrackingFilter = (typeof TRACKING_FILTERS)[number];

/** Joueur, ou MJ : « j'ai fait jouer ». */
export const PLAY_ROLES = ["player", "gm"] as const;
export type PlayRole = (typeof PLAY_ROLES)[number];

export const PLAY_OUTCOMES = ["inProgress", "finished", "abandoned"] as const;
export type PlayOutcome = (typeof PLAY_OUTCOMES)[number];

/**
 * Étiquettes de l'avis rapide : une liste fixe, sans texte libre public. Une
 * étiquette se compte et se traduit ; un commentaire se modère.
 */
export const REVIEW_TAGS = [
  "replay",
  "atmosphere",
  "beginners",
  "twists",
  "longPrep",
  "railroaded",
  "tooLong",
] as const;
export type ReviewTag = (typeof REVIEW_TAGS)[number];

/** Seuils sous lesquels la communauté se tait : en dessous, une moyenne désigne quelqu'un. */
export const MIN_COMMUNITY_PLAYS = 3;
export const MIN_COMMUNITY_REVIEWS = 3;
/** Part des valeurs écartées à chaque bout avant la moyenne : une partie notée 200 h par erreur ne fausse rien. */
export const TRIM_RATIO = 0.1;

export type Play = {
  id: string;
  role: PlayRole;
  /** Un groupe de jeu de l'utilisateur ; son nom est recopié dans `with`. */
  playGroupId?: string;
  /** Avec qui : le nom du groupe, ou un texte libre (« Convention Octogones »). */
  with?: string;
  /** Dates `AAAA-MM-JJ`. */
  startedAt?: string;
  endedAt?: string;
  sessions?: number;
  /** Durée réelle totale, en minutes. */
  minutes?: number;
  players?: number;
  outcome: PlayOutcome;
  /** Avis rapide : 1 à 5 étoiles. */
  rating?: number;
  tags?: ReviewTag[];
  /** Le scénario du recueil sur lequel porte la partie. */
  scenario?: string;
  /** Note de la partie, privée. */
  note?: string;
  createdAt: string;
};

export type Tracking = {
  /** Le titre suivi : `work`, sinon l'identifiant du produit. */
  key: string;
  status?: TrackingStatus;
  notes?: string;
  /** Scénarios cochés d'un recueil. */
  parts: string[];
  plays: Play[];
  updatedAt?: string;
};

/** Le titre que suit un produit : son `work`, sinon son propre identifiant. */
export function trackingKey(productId: string, attributes: Record<string, unknown> | undefined): string {
  const work = attributes?.[RPG_ATTRIBUTES.work];
  return typeof work === "string" && work.length > 0 ? work : productId;
}

/** Une aventure se joue ; tout autre livre se lit. */
export function isAdventure(attributes: Record<string, unknown> | undefined): boolean {
  return attributes?.[RPG_ATTRIBUTES.category] === RPG_CATEGORIES.adventure;
}

/**
 * Le statut après l'enregistrement d'une partie.
 *
 * Une partie terminée fait passer le titre à « Joué » ; une partie en cours, à
 * « En cours » ; une partie abandonnée, à « Abandonné » — sauf si le titre est
 * déjà plus avancé : une partie abandonnée ne défait pas un scénario joué
 * ailleurs. Le statut reste ensuite modifiable à la main.
 */
export function statusAfterPlay(current: TrackingStatus | undefined, outcome: PlayOutcome): TrackingStatus {
  if (outcome === "finished") return "done";
  if (current === "done") return "done";
  if (outcome === "inProgress") return "inProgress";
  return current === "inProgress" || current === undefined || current === "toPlay" ? "abandoned" : current;
}

/**
 * Le statut d'un recueil d'après ses scénarios cochés : tout coché = joué,
 * une partie = en cours. Un recueil abandonné le reste tant que rien n'est
 * coché de plus.
 */
export function statusFromParts(
  current: TrackingStatus | undefined,
  parts: string[],
  scenarios: string[]
): TrackingStatus | undefined {
  if (scenarios.length === 0) return current;
  const done = scenarios.filter((title) => parts.includes(title)).length;
  if (done === scenarios.length) return "done";
  if (done > 0) return current === "abandoned" ? "abandoned" : "inProgress";
  return current === "done" ? "inProgress" : current;
}

/** Les scénarios cochés, ramenés à ceux du recueil, sans doublon ni ordre de saisie. */
export function normalizeParts(parts: string[], scenarios: string[]): string[] {
  return scenarios.filter((title) => parts.includes(title));
}

/**
 * Moyenne coupée : les `ratio` plus petites et plus grandes valeurs sont
 * écartées avant la moyenne. Sous dix valeurs, rien n'est coupé.
 */
export function trimmedMean(values: number[], ratio = TRIM_RATIO): number | undefined {
  if (values.length === 0) return undefined;
  const sorted = [...values].sort((a, b) => a - b);
  const cut = Math.floor(sorted.length * ratio);
  const kept = sorted.slice(cut, sorted.length - cut);
  return kept.reduce((sum, value) => sum + value, 0) / kept.length;
}

/** Ce que tout le monde voit sur la fiche : « Sur Joutes ». */
export type CommunityStats = {
  /** Membres qui l'ont joué (statut « Joué » ou une partie terminée). */
  members: number;
  /** Dont ceux qui l'ont fait jouer en MJ. */
  gms: number;
  /** Parties terminées. */
  plays: number;
  /** Moyennes, présentes à partir de `MIN_COMMUNITY_PLAYS` valeurs. */
  sessions?: number;
  minutes?: number;
  /** Moyenne des avis, à partir de `MIN_COMMUNITY_REVIEWS` avis. */
  rating?: number;
  reviews: number;
  /** Les étiquettes les plus citées, présentes avec la note. */
  tags: { tag: ReviewTag; count: number }[];
};

/** Un suivi tel que la communauté le lit : sans notes, sans noms. */
export type CommunitySource = {
  userId: string;
  status?: TrackingStatus;
  plays: Pick<Play, "role" | "outcome" | "sessions" | "minutes" | "rating" | "tags" | "endedAt" | "startedAt" | "createdAt">[];
};

function playDate(play: CommunitySource["plays"][number]): string {
  return play.endedAt ?? play.startedAt ?? play.createdAt;
}

/**
 * Les chiffres de la communauté pour un titre.
 *
 * - Un membre compte une fois, qu'il ait joué le scénario une fois ou cinq.
 * - Les durées se moyennent sur les parties terminées, chacune sur celles qui
 *   la renseignent.
 * - L'avis d'un membre est le dernier qu'il a donné : un MJ qui fait jouer un
 *   scénario à cinq tables n'a qu'une voix.
 */
export function communityStats(sources: CommunitySource[]): CommunityStats {
  let members = 0;
  let gms = 0;
  let plays = 0;
  const sessions: number[] = [];
  const minutes: number[] = [];
  const ratings: number[] = [];
  const tagCounts = new Map<ReviewTag, number>();

  for (const source of sources) {
    const finished = source.plays.filter((play) => play.outcome === "finished");
    if (source.status === "done" || finished.length > 0) members += 1;
    if (finished.some((play) => play.role === "gm")) gms += 1;

    plays += finished.length;
    for (const play of finished) {
      if (play.sessions) sessions.push(play.sessions);
      if (play.minutes) minutes.push(play.minutes);
    }

    const reviewed = source.plays
      .filter((play) => typeof play.rating === "number")
      .sort((a, b) => playDate(b).localeCompare(playDate(a)))[0];
    if (reviewed?.rating) {
      ratings.push(reviewed.rating);
      for (const tag of new Set(reviewed.tags ?? [])) {
        tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
      }
    }
  }

  const enoughReviews = ratings.length >= MIN_COMMUNITY_REVIEWS;
  return {
    members,
    gms,
    plays,
    ...(sessions.length >= MIN_COMMUNITY_PLAYS ? { sessions: trimmedMean(sessions) } : {}),
    ...(minutes.length >= MIN_COMMUNITY_PLAYS ? { minutes: trimmedMean(minutes) } : {}),
    ...(enoughReviews ? { rating: ratings.reduce((sum, value) => sum + value, 0) / ratings.length } : {}),
    reviews: ratings.length,
    tags: enoughReviews
      ? [...tagCounts.entries()]
          .map(([tag, count]) => ({ tag, count }))
          .sort((a, b) => b.count - a.count || REVIEW_TAGS.indexOf(a.tag) - REVIEW_TAGS.indexOf(b.tag))
          .slice(0, 3)
      : [],
  };
}

/** Le carnet de jeu d'une gamme, en tête de « Ma collection ». */
export type PlayLog = {
  adventuresTotal: number;
  adventuresPlayed: number;
  adventuresInProgress: number;
  /** Aventures que j'ai fait jouer, et le nombre de parties en MJ. */
  gmAdventures: number;
  gmPlays: number;
  /** Temps de jeu noté, toutes parties confondues. */
  minutes: number;
  sessions: number;
  booksTotal: number;
  booksRead: number;
};

/**
 * Le carnet de jeu d'une gamme. Les titres sont ceux du catalogue (`works`,
 * un par titre, avec sa nature) ; un suivi dont le titre a disparu du
 * catalogue ne compte plus.
 */
export function playLog(works: { key: string; adventure: boolean }[], trackings: Tracking[]): PlayLog {
  const byKey = new Map(trackings.map((tracking) => [tracking.key, tracking]));
  const log: PlayLog = {
    adventuresTotal: 0,
    adventuresPlayed: 0,
    adventuresInProgress: 0,
    gmAdventures: 0,
    gmPlays: 0,
    minutes: 0,
    sessions: 0,
    booksTotal: 0,
    booksRead: 0,
  };

  for (const work of works) {
    const tracking = byKey.get(work.key);
    if (work.adventure) {
      log.adventuresTotal += 1;
      if (tracking?.status === "done") log.adventuresPlayed += 1;
      if (tracking?.status === "inProgress") log.adventuresInProgress += 1;
    } else {
      log.booksTotal += 1;
      if (tracking?.status === "done") log.booksRead += 1;
    }
    if (!tracking) continue;

    const gmPlays = tracking.plays.filter((play) => play.role === "gm").length;
    if (gmPlays > 0) log.gmAdventures += work.adventure ? 1 : 0;
    log.gmPlays += gmPlays;
    for (const play of tracking.plays) {
      log.minutes += play.minutes ?? 0;
      log.sessions += play.sessions ?? 0;
    }
  }

  return log;
}

/** Vrai si un suivi ne dit plus rien et peut disparaître. */
export function isEmptyTracking(tracking: Pick<Tracking, "status" | "notes" | "parts" | "plays">): boolean {
  return !tracking.status && !tracking.notes && tracking.parts.length === 0 && tracking.plays.length === 0;
}
