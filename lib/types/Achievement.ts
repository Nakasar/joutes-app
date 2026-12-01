import type { StatusTone } from "@/lib/achievements/status-tone";
import type {
  AchievementFamily,
  AchievementRank,
  AchievementSeason,
  AchievementTier,
} from "@/lib/achievements/model";
import type { AchievementMetric } from "@/lib/achievements/metrics-catalog";

export type AchievementMode = "auto" | "manual";

export interface Achievement {
  id: string;
  name: string;
  description: string;
  // Emoji héritée : conservée pour les anciens succès (repli d'affichage).
  icon?: string;
  // URL d'une image carrée importée, prioritaire sur l'emoji à l'affichage.
  iconImage?: string;
  /**
   * Pictogramme de l'emblème (nom d'icône de `lib/achievements/emblems.ts`),
   * dessiné au centre de l'écu quand il n'y a pas d'image importée.
   */
  emblem?: string;
  /**
   * Points d'un succès à un seul rang. Pour un succès à paliers, ce sont les
   * points de chaque palier qui comptent (`tiers`).
   */
  points: number;
  /** Catégorie libre d'avant la refonte : remplacée par `family`, gardée en repli. */
  category?: string;
  isHidden?: boolean;
  /**
   * Affiché en badge à côté du pseudonyme, et non seulement dans la liste des
   * succès. C'est ce qui distingue un statut — « Fondateur », « Modérateur » —
   * d'un succès ordinaire. Un statut n'ouvre aucun droit : c'est de la
   * reconnaissance, pas de l'accès.
   */
  isStatus?: boolean;
  /** Teinte du badge, parmi `lib/achievements/status-tone.ts`. */
  statusTone?: StatusTone;

  /** Clé stable, lisible, que le code connaît (`collection.cards`). Figée après création. */
  key?: string;
  family?: AchievementFamily;
  /** `auto` : gagné par le moteur sur une mesure. `manual` : accordé par l'équipe. Absent = manuel. */
  mode?: AchievementMode;
  metric?: AchievementMetric;
  /** Les paliers d'un succès automatique, du bronze au légendaire. */
  tiers?: AchievementTier[];
  /** Le rang d'un succès à un seul rang (manuel). Absent = bronze. */
  rank?: AchievementRank;
  /** Succès de saison : gagnable seulement pendant ces jours, une fois par an. */
  season?: AchievementSeason;
  /** Ne se gagne plus ; reste affiché chez ceux qui l'ont. */
  retired?: boolean;
  /**
   * Réservé à la progression des contributions (issue #461) : l'accessoire
   * offert avec ce succès. Lu nulle part tant que les accessoires n'existent pas.
   */
  reward?: { accessoryId?: string };
}

export type UnlockSource = "auto" | "admin";

export interface UserAchievement {
  id: string;
  userId: string;
  achievementId: string;
  unlockedAt: Date;
  /** Le rang gagné. Absent sur les déblocages d'avant la refonte. */
  rank?: AchievementRank;
  /** Le périmètre d'un succès qui se gagne plusieurs fois (`riftbound:OGN`, `2026`). */
  scope?: string;
  /** Ce que le périmètre désigne, écrit pour un humain (« Origins · Riftbound »). */
  scopeLabel?: string;
  /** Points rapportés, figés au déblocage : changer un barème ne réécrit pas le passé. */
  points?: number;
  source?: UnlockSource;
  /** Quand le joueur a vu l'annonce du déblocage (toast ou célébration). */
  seenAt?: Date;
}

export interface AchievementWithUnlockInfo extends Achievement {
  unlockedAt?: Date;
}
