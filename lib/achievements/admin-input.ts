import type { Achievement } from "@/lib/types/Achievement";
import { isStatusTone } from "./status-tone";
import { isAchievementMetric, metricDefinition } from "./metrics-catalog";
import {
  ACHIEVEMENT_FAMILIES,
  isAchievementFamily,
  isAchievementRank,
  isValidSeason,
  normalizeTiers,
  RANK_POINTS,
  type AchievementTier,
} from "./model";

/**
 * Ce que l'administration (formulaire et outils MCP) peut écrire sur un succès,
 * relu et mis en cohérence ici, sans base.
 *
 * - un succès **automatique** porte une mesure et des paliers ; ses points
 *   sont ceux de son premier palier, il n'a pas de rang propre ;
 * - un succès **manuel** porte un rang ; ses points suivent le barème du rang
 *   sauf s'ils sont donnés, et un statut ne rapporte rien ;
 * - la clé ne se pose qu'à la création et ne change plus : le code et le
 *   moteur s'en servent pour retrouver un succès.
 */

export type AchievementInput = {
  key?: unknown;
  name?: unknown;
  description?: unknown;
  family?: unknown;
  mode?: unknown;
  rank?: unknown;
  points?: unknown;
  metric?: unknown;
  tiers?: unknown;
  season?: unknown;
  emblem?: unknown;
  iconImage?: unknown;
  isHidden?: unknown;
  isStatus?: unknown;
  statusTone?: unknown;
  retired?: unknown;
};

export type AchievementWrite = {
  set: Partial<Omit<Achievement, "id">>;
  unset: (keyof Achievement)[];
};

const KEY_PATTERN = /^[a-z0-9][a-z0-9.-]{1,63}$/;
const EMBLEM_PATTERN = /^[a-z0-9-]{1,40}$/;

function text(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

/**
 * Relit une saisie complète (création) ou partielle (`existing` donné :
 * modification, les champs absents gardent leur valeur). Rend l'écriture à
 * faire, ou la raison du refus, en français.
 */
export function readAchievementInput(
  input: AchievementInput,
  existing?: Achievement,
): { ok: true; write: AchievementWrite; key?: string } | { ok: false; error: string } {
  const pick = <K extends keyof AchievementInput>(field: K) =>
    input[field] !== undefined ? input[field] : existing ? (existing as unknown as Record<string, unknown>)[field] : undefined;

  const name = text(pick("name"));
  const description = text(pick("description"));
  if (!name) return { ok: false, error: "Le nom est obligatoire." };
  if (!description) return { ok: false, error: "La description est obligatoire." };

  let key: string | undefined;
  if (!existing) {
    const raw = text(input.key);
    if (raw) {
      if (!KEY_PATTERN.test(raw)) return { ok: false, error: "La clé s'écrit en minuscules, chiffres, points et tirets (« legacy.beta-tester »)." };
      key = raw;
    }
  } else if (input.key !== undefined && input.key !== existing.key) {
    return { ok: false, error: "La clé d'un succès ne change pas après sa création." };
  }

  const family = pick("family") ?? "joutes";
  if (!isAchievementFamily(family)) return { ok: false, error: `Famille inconnue : ${String(family)}.` };

  const mode = pick("mode") === "auto" ? "auto" : "manual";
  const isStatus = Boolean(pick("isStatus"));
  const isHidden = Boolean(pick("isHidden"));
  const retired = Boolean(pick("retired"));

  const emblem = text(pick("emblem"));
  if (emblem && !EMBLEM_PATTERN.test(emblem)) return { ok: false, error: `Emblème illisible : ${emblem}.` };

  const statusTone = pick("statusTone");
  const toneOk = typeof statusTone === "string" && isStatusTone(statusTone);
  if (statusTone !== undefined && statusTone !== null && !toneOk) {
    return { ok: false, error: `Teinte de statut inconnue : ${String(statusTone)}.` };
  }

  const set: Partial<Omit<Achievement, "id">> = {
    name,
    description,
    family,
    category: ACHIEVEMENT_FAMILIES[family].label,
    mode,
    isHidden,
    isStatus,
    retired,
    ...(emblem ? { emblem } : {}),
    ...(isStatus && toneOk ? { statusTone: statusTone as Achievement["statusTone"] } : {}),
  };
  const unset: (keyof Achievement)[] = [];
  if (!emblem && existing?.emblem) unset.push("emblem");

  // L'image : une chaîne vide la retire, l'affichage retombe sur l'emblème.
  const iconImage = input.iconImage;
  if (typeof iconImage === "string") {
    if (iconImage.trim()) set.iconImage = iconImage.trim();
    else if (existing?.iconImage) unset.push("iconImage");
  }

  if (mode === "auto") {
    const metric = pick("metric");
    if (!isAchievementMetric(metric)) return { ok: false, error: "Un succès automatique demande une mesure connue." };
    const rawTiers = pick("tiers");
    if (!Array.isArray(rawTiers)) return { ok: false, error: "Un succès automatique demande au moins un palier." };
    const tiers = normalizeTiers(
      rawTiers.map((tier: Partial<AchievementTier>) => ({
        rank: tier?.rank as AchievementTier["rank"],
        threshold: Number(tier?.threshold),
        points: tier?.points === undefined || tier?.points === null || (tier.points as unknown) === ""
          ? isAchievementRank(tier?.rank) ? RANK_POINTS[tier.rank] : NaN
          : Number(tier.points),
      })),
    );
    if (!tiers) return { ok: false, error: "Paliers invalides : un par rang, des seuils d'au moins 1 qui montent avec le rang." };
    if (metricDefinition(metric).kind === "completion" && tiers.some((tier) => tier.threshold !== 1)) {
      return { ok: false, error: "Une complétion (Play Set, gamme) se gagne d'un coup : un palier, seuil 1." };
    }

    const season = pick("season") as Achievement["season"] | undefined | null;
    if (metricDefinition(metric).seasonal) {
      if (!season || !isValidSeason(season)) return { ok: false, error: "Cette mesure compte pendant une saison : donnez le mois et les jours." };
      set.season = { month: season.month, fromDay: season.fromDay, toDay: season.toDay };
    } else {
      if (input.season) return { ok: false, error: "Seules les mesures de saison acceptent une saison." };
      if (existing?.season) unset.push("season");
    }

    set.metric = metric;
    set.tiers = tiers;
    set.points = isStatus ? 0 : tiers[0].points;
    if (existing?.rank) unset.push("rank");
  } else {
    const rank = pick("rank") ?? "bronze";
    if (!isAchievementRank(rank)) return { ok: false, error: `Rang inconnu : ${String(rank)}.` };
    const rawPoints = input.points !== undefined ? input.points : existing && existing.rank === rank ? existing.points : undefined;
    const points = isStatus ? 0 : rawPoints === undefined || rawPoints === "" ? RANK_POINTS[rank] : Number(rawPoints);
    if (!Number.isFinite(points) || points < 0) return { ok: false, error: "Les points sont un nombre positif." };
    set.rank = rank;
    set.points = Math.floor(points);
    for (const field of ["metric", "tiers", "season"] as const) if (existing?.[field]) unset.push(field);
  }

  return { ok: true, write: { set, unset }, ...(key ? { key } : {}) };
}
