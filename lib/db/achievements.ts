import db from "@/lib/mongodb";
import { Achievement, UserAchievement, AchievementWithUnlockInfo, type UnlockSource } from "@/lib/types/Achievement";
import { WithId, Document, ObjectId } from "mongodb";
import { DEFAULT_RANK, isAchievementFamily, isAchievementRank, type AchievementRank } from "@/lib/achievements/model";
import { isAchievementMetric } from "@/lib/achievements/metrics-catalog";

const ACHIEVEMENTS_COLLECTION = "achievements";
const USER_ACHIEVEMENTS_COLLECTION = "user-achievements";
/** La dernière valeur lue de chaque mesure, par compte : de quoi tracer les barres de progression. */
export const ACHIEVEMENT_PROGRESS_COLLECTION = "user-achievement-progress";

function toAchievement(doc: WithId<Document>): Achievement {
  return {
    id: doc._id.toString(),
    name: doc.name,
    description: doc.description,
    icon: doc.icon,
    iconImage: doc.iconImage,
    emblem: doc.emblem,
    points: doc.points || 0,
    category: doc.category,
    isHidden: doc.isHidden || false,
    // Conversion explicite, comme le reste : un champ ajouté au type mais oublié
    // ici serait écrit en base et jamais relu.
    isStatus: doc.isStatus || false,
    statusTone: doc.statusTone,
    ...(typeof doc.key === "string" ? { key: doc.key } : {}),
    ...(isAchievementFamily(doc.family) ? { family: doc.family } : {}),
    mode: doc.mode === "auto" ? "auto" : "manual",
    ...(isAchievementMetric(doc.metric) ? { metric: doc.metric } : {}),
    ...(Array.isArray(doc.tiers) && doc.tiers.length > 0 ? { tiers: doc.tiers } : {}),
    ...(isAchievementRank(doc.rank) ? { rank: doc.rank } : {}),
    ...(doc.season ? { season: doc.season } : {}),
    ...(doc.retired ? { retired: true } : {}),
    ...(doc.reward ? { reward: doc.reward } : {}),
  };
}

function toUserAchievement(doc: WithId<Document>): UserAchievement {
  return {
    id: doc._id.toString(),
    userId: doc.userId,
    achievementId: doc.achievementId,
    unlockedAt: doc.unlockedAt,
    ...(isAchievementRank(doc.rank) ? { rank: doc.rank } : {}),
    ...(typeof doc.scope === "string" ? { scope: doc.scope } : {}),
    ...(typeof doc.scopeLabel === "string" ? { scopeLabel: doc.scopeLabel } : {}),
    ...(typeof doc.points === "number" ? { points: doc.points } : {}),
    ...(doc.source ? { source: doc.source } : {}),
    ...(doc.seenAt ? { seenAt: doc.seenAt } : {}),
  };
}

export async function getAllAchievements(): Promise<Achievement[]> {
  const docs = await db.collection(ACHIEVEMENTS_COLLECTION).find({}).toArray();
  return docs.map(toAchievement);
}

export async function getAchievementById(id: string): Promise<Achievement | null> {
  try {
    const doc = await db.collection(ACHIEVEMENTS_COLLECTION).findOne({ _id: new ObjectId(id) });
    return doc ? toAchievement(doc) : null;
  } catch {
    return null;
  }
}

export async function getAchievementByKey(key: string): Promise<Achievement | null> {
  const doc = await db.collection(ACHIEVEMENTS_COLLECTION).findOne({ key });
  return doc ? toAchievement(doc) : null;
}

/** Les succès automatiques en service : ce que le moteur évalue. */
export async function getAutoAchievements(): Promise<Achievement[]> {
  const docs = await db.collection(ACHIEVEMENTS_COLLECTION).find({ mode: "auto", retired: { $ne: true } }).toArray();
  return docs.map(toAchievement);
}

export async function getUserAchievements(userId: string): Promise<UserAchievement[]> {
  const docs = await db.collection(USER_ACHIEVEMENTS_COLLECTION).find({ userId }).toArray();
  return docs.map(toUserAchievement);
}

/**
 * Le catalogue, annoté de la **première** date de déblocage de chaque succès.
 *
 * Garde la forme d'avant la refonte : les statuts, la vitrine d'un profil et
 * l'API publique en dépendent. Le détail par rang et par périmètre se lit avec
 * `getUserAchievements`.
 */
export async function getAchievementsForUser(userId: string): Promise<AchievementWithUnlockInfo[]> {
  const allAchievements = await getAllAchievements();
  const userAchievements = await getUserAchievements(userId);

  const unlockedMap = new Map<string, Date>();
  userAchievements.forEach(ua => {
    const known = unlockedMap.get(ua.achievementId);
    if (!known || new Date(ua.unlockedAt).getTime() < new Date(known).getTime()) {
      unlockedMap.set(ua.achievementId, ua.unlockedAt);
    }
  });

  return allAchievements.map(achievement => ({
    ...achievement,
    unlockedAt: unlockedMap.get(achievement.id),
  }));
}

/**
 * Résultat d'un déblocage. Le booléen d'origine confondait « ce succès n'existe
 * pas » et « il l'a déjà », si bien que l'interface ne pouvait qu'afficher les
 * deux à la fois — le message disait littéralement « déjà débloqué ou n'existe
 * pas ». Deux causes, deux réponses.
 */
export type UnlockOutcome = "unlocked" | "already-unlocked" | "not-found";

/**
 * Écrit un déblocage s'il n'existe pas encore : un rang, dans un périmètre.
 *
 * Un `upsert` sur la clé (compte, succès, rang, périmètre) plutôt qu'une lecture
 * puis une écriture : deux évaluations qui se croisent ne donnent qu'un
 * déblocage. `scope: null` retrouve aussi les déblocages sans périmètre.
 *
 * Les déblocages d'avant la refonte n'ont pas de rang : pour un succès à un seul
 * rang, ils comptent comme ce rang-là (voir le filtre `$in`).
 */
export async function recordUnlock(input: {
  userId: string;
  achievementId: string;
  rank: AchievementRank;
  points: number;
  scope?: string;
  scopeLabel?: string;
  source: UnlockSource;
  legacyRankless?: boolean;
  now?: Date;
}): Promise<boolean> {
  const rankFilter = input.legacyRankless ? { $in: [input.rank, null] } : input.rank;
  const result = await db.collection(USER_ACHIEVEMENTS_COLLECTION).updateOne(
    { userId: input.userId, achievementId: input.achievementId, rank: rankFilter, scope: input.scope ?? null },
    {
      $setOnInsert: {
        userId: input.userId,
        achievementId: input.achievementId,
        rank: input.rank,
        ...(input.scope ? { scope: input.scope } : {}),
        ...(input.scopeLabel ? { scopeLabel: input.scopeLabel } : {}),
        points: input.points,
        source: input.source,
        unlockedAt: input.now ?? new Date(),
      },
    },
    { upsert: true },
  ).catch((error) => {
    // L'index unique a refusé un doublon écrit au même instant par une autre
    // évaluation : le déblocage existe, rien de nouveau.
    if (isDuplicateKey(error)) return null;
    throw error;
  });
  return result?.upsertedCount === 1;
}

function isDuplicateKey(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: number }).code === 11000;
}

export async function unlockAchievementById(
  userId: string,
  achievementId: string,
  options: { rank?: AchievementRank; scope?: string; scopeLabel?: string } = {},
): Promise<UnlockOutcome> {
  const achievement = await getAchievementById(achievementId);
  if (!achievement) {
    console.error(`Achievement not found: ${achievementId}`);
    return "not-found";
  }

  // Le rang demandé, sinon celui du succès, sinon le premier de ses paliers.
  const rank = options.rank ?? achievement.rank ?? achievement.tiers?.[0]?.rank ?? DEFAULT_RANK;
  const tier = achievement.tiers?.find((item) => item.rank === rank);
  const created = await recordUnlock({
    userId,
    achievementId,
    rank,
    points: tier?.points ?? achievement.points,
    scope: options.scope,
    scopeLabel: options.scopeLabel,
    source: "admin",
    legacyRankless: !achievement.tiers,
  });

  return created ? "unlocked" : "already-unlocked";
}

/**
 * Retire un succès à un compte : tous ses rangs, ou un seul.
 *
 * ⚠️ `achievementId` est comparé **en tant que chaîne**, sans `new ObjectId(...)`.
 * C'est ainsi que les déblocages l'écrivent, et c'est aussi ce que fait la
 * cascade de `deleteAchievement`. L'envelopper « pour faire propre » ferait
 * silencieusement ne rien supprimer.
 */
export async function revokeAchievementById(userId: string, achievementId: string, rank?: AchievementRank): Promise<boolean> {
  const result = await db.collection(USER_ACHIEVEMENTS_COLLECTION).deleteMany({
    userId,
    achievementId,
    ...(rank ? { rank } : {}),
  });

  return result.deletedCount > 0;
}

/** Combien de comptes ont débloqué chaque succès, par identifiant de succès (tous rangs confondus). */
export async function countAchievementHolders(): Promise<Map<string, number>> {
  const rows = await db
    .collection(USER_ACHIEVEMENTS_COLLECTION)
    .aggregate<{ _id: string; count: number }>([
      { $group: { _id: { achievementId: "$achievementId", userId: "$userId" } } },
      { $group: { _id: "$_id.achievementId", count: { $sum: 1 } } },
    ])
    .toArray();
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

/**
 * Combien de comptes ont chaque rang de chaque succès : la rareté. Clé :
 * `succès|rang`. Un déblocage sans rang compte comme le rang par défaut.
 */
export async function countRankHolders(): Promise<Map<string, number>> {
  const rows = await db
    .collection(USER_ACHIEVEMENTS_COLLECTION)
    .aggregate<{ _id: { achievementId: string; rank: string | null }; count: number }>([
      { $group: { _id: { achievementId: "$achievementId", rank: "$rank", userId: "$userId" } } },
      { $group: { _id: { achievementId: "$_id.achievementId", rank: "$_id.rank" }, count: { $sum: 1 } } },
    ])
    .toArray();
  const holders = new Map<string, number>();
  for (const row of rows) {
    const key = `${row._id.achievementId}|${row._id.rank ?? DEFAULT_RANK}`;
    holders.set(key, (holders.get(key) ?? 0) + row.count);
  }
  return holders;
}

/** Le dénominateur de la rareté : les comptes de Joutes. Estimé, c'est un pourcentage. */
export async function countAccounts(): Promise<number> {
  return db.collection("user").estimatedDocumentCount();
}

export async function createAchievement(achievement: Omit<Achievement, "id">): Promise<Achievement> {
  const result = await db.collection(ACHIEVEMENTS_COLLECTION).insertOne(achievement);
  return {
    ...achievement,
    id: result.insertedId.toString(),
  };
}

export async function updateAchievement(
  id: string,
  achievement: Partial<Omit<Achievement, "id">>,
  unset: (keyof Achievement)[] = [],
): Promise<boolean> {
  const result = await db.collection(ACHIEVEMENTS_COLLECTION).updateOne(
    { _id: new ObjectId(id) },
    {
      $set: achievement,
      ...(unset.length > 0 ? { $unset: Object.fromEntries(unset.map((field) => [field, ""])) } : {}),
    },
  );
  return result.modifiedCount > 0;
}

export async function deleteAchievement(id: string): Promise<boolean> {
  const result = await db.collection(ACHIEVEMENTS_COLLECTION).deleteOne({ _id: new ObjectId(id) });

  if (result.deletedCount && result.deletedCount > 0) {
    // Cascade delete: remove all user achievement records linked to this achievement
    await db.collection(USER_ACHIEVEMENTS_COLLECTION).deleteMany({ achievementId: id });
    return true;
  }

  return false;
}

/* ------------------------------------------------------------------------ */
/* Progression                                                               */
/* ------------------------------------------------------------------------ */

export type ProgressRow = {
  metric: string;
  scope?: string;
  scopeLabel?: string;
  value: number;
  target?: number;
  updatedAt: Date;
};

/**
 * Remplace les lectures d'une mesure pour un compte. Une complétion qui n'a plus
 * de lecture pour un périmètre (extension vidée) perd sa ligne.
 */
export async function saveProgress(
  userId: string,
  metric: string,
  readings: { value: number; target?: number; scope?: string; scopeLabel?: string }[],
  now: Date,
): Promise<void> {
  const collection = db.collection(ACHIEVEMENT_PROGRESS_COLLECTION);
  const scopes = readings.map((reading) => reading.scope ?? null);
  await collection.deleteMany({ userId, metric, scope: { $nin: scopes } });
  if (readings.length === 0) return;
  await collection.bulkWrite(
    readings.map((reading) => ({
      updateOne: {
        filter: { userId, metric, scope: reading.scope ?? null },
        update: {
          $set: {
            userId,
            metric,
            scope: reading.scope ?? null,
            ...(reading.scopeLabel ? { scopeLabel: reading.scopeLabel } : {}),
            value: reading.value,
            ...(reading.target !== undefined ? { target: reading.target } : {}),
            updatedAt: now,
          },
        },
        upsert: true,
      },
    })),
    { ordered: false },
  ).catch((error) => {
    // Deux évaluations simultanées : l'autre a écrit la même ligne, la nôtre est de trop.
    if (isDuplicateKey(error) || (error as { writeErrors?: { code?: number }[] })?.writeErrors?.every?.((item) => item.code === 11000)) return;
    throw error;
  });
}

export async function getProgress(userId: string): Promise<ProgressRow[]> {
  const docs = await db
    .collection(ACHIEVEMENT_PROGRESS_COLLECTION)
    .find({ userId, metric: { $not: /^__/ } })
    .toArray();
  return docs.map((doc) => ({
    metric: doc.metric,
    ...(doc.scope ? { scope: doc.scope } : {}),
    ...(doc.scopeLabel ? { scopeLabel: doc.scopeLabel } : {}),
    value: doc.value ?? 0,
    ...(typeof doc.target === "number" ? { target: doc.target } : {}),
    updatedAt: doc.updatedAt,
  }));
}

/**
 * Réserve une relecture des mesures qui changent avec le temps (évènements
 * passés, ancienneté) : `true` si la dernière date de plus de `everyMs`. Écrit
 * la date dans la même opération, pour que deux onglets ne relisent pas tous
 * les deux.
 */
export async function claimTimedRefresh(userId: string, slot: string, now: Date, everyMs: number): Promise<boolean> {
  const collection = db.collection(ACHIEVEMENT_PROGRESS_COLLECTION);
  const metric = `__${slot}`;
  const existing = await collection.findOne({ userId, metric }, { projection: { _id: 1 } });
  if (!existing) {
    try {
      await collection.insertOne({ userId, metric, scope: null, value: 0, updatedAt: now });
      return true;
    } catch (error) {
      if (isDuplicateKey(error)) return false;
      throw error;
    }
  }
  const result = await collection.updateOne(
    { _id: existing._id, updatedAt: { $lt: new Date(now.getTime() - everyMs) } },
    { $set: { updatedAt: now } },
  );
  return result.modifiedCount === 1;
}

/* ------------------------------------------------------------------------ */
/* Annonces                                                                  */
/* ------------------------------------------------------------------------ */

/** Les déblocages pas encore annoncés au joueur, du plus ancien au plus récent. */
export async function getUnseenUnlocks(userId: string, limit = 10): Promise<UserAchievement[]> {
  const docs = await db
    .collection(USER_ACHIEVEMENTS_COLLECTION)
    .find({ userId, source: "auto", seenAt: { $exists: false } })
    .sort({ unlockedAt: 1 })
    .limit(limit)
    .toArray();
  return docs.map(toUserAchievement);
}

export async function markUnlocksSeen(userId: string, ids: string[], now = new Date()): Promise<void> {
  const objectIds = ids.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  if (objectIds.length === 0) return;
  await db
    .collection(USER_ACHIEVEMENTS_COLLECTION)
    .updateMany({ _id: { $in: objectIds }, userId }, { $set: { seenAt: now } });
}

/* ------------------------------------------------------------------------ */
/* Classement                                                                */
/* ------------------------------------------------------------------------ */

/**
 * Le classement des succès : la Renommée.
 *
 * Chaque déblocage porte ses points depuis la refonte ; ceux d'avant reprennent
 * les points du succès. Le score se calcule **en mémoire** plutôt que par une
 * jointure : les déblocages portent `achievementId` en chaîne alors que les
 * succès portent un `ObjectId`, si bien qu'un `$lookup` demanderait une
 * conversion à chaque document. Le catalogue tient dans une lecture — c'est
 * déjà l'arbitrage de `lib/db/user-badges.ts` — et le regroupement, lui, se fait
 * bien en base.
 *
 * Les succès cachés comptent : ne pas les afficher n'est pas ne pas les avoir.
 */
export type LeaderboardRow = { userId: string; points: number; unlocked: number };

async function readScores(): Promise<LeaderboardRow[]> {
  const [achievements, rows] = await Promise.all([
    getAllAchievements(),
    db
      .collection(USER_ACHIEVEMENTS_COLLECTION)
      .aggregate<{ _id: string; unlocks: { achievementId: string; points?: number }[] }>([
        { $group: { _id: "$userId", unlocks: { $push: { achievementId: "$achievementId", points: "$points" } } } },
      ])
      .toArray(),
  ]);

  const points = new Map(achievements.map((achievement) => [achievement.id, achievement.points]));

  return rows
    .map((row) => ({
      userId: row._id,
      unlocked: row.unlocks.length,
      points: row.unlocks.reduce(
        (total, unlock) => total + (typeof unlock.points === "number" ? unlock.points : points.get(unlock.achievementId) ?? 0),
        0,
      ),
    }))
    // À points égaux, celui qui a débloqué le plus de succès passe devant : il a
    // fait plus de choses, même si elles valaient moins.
    .sort((a, b) => b.points - a.points || b.unlocked - a.unlocked);
}

/**
 * Le classement, restreint aux comptes qu'on accepte d'y voir figurer.
 *
 * L'allowlist est passée plutôt que devinée : ce module ne connaît pas la
 * confidentialité d'un profil, et un classement qui montrerait trois comptes
 * publics tout en annonçant un rang calculé sur tout le monde annoncerait un
 * rang qui ne correspond à aucune place visible.
 *
 * Rend le classement **entier** : le rang d'un compte est son index, et le
 * tronquer ici obligerait à le recalculer ailleurs.
 */
export async function readAchievementsRanking(
  eligibleUserIds: ReadonlySet<string>,
): Promise<LeaderboardRow[]> {
  return (await readScores()).filter((row) => eligibleUserIds.has(row.userId));
}

/* ------------------------------------------------------------------------ */
/* Vitrine du profil                                                         */
/* ------------------------------------------------------------------------ */

/** Les succès que le joueur a choisi de mettre en avant sur son profil (vide = les plus rares). */
export async function getAchievementShowcase(userId: string): Promise<string[]> {
  if (!ObjectId.isValid(userId)) return [];
  const doc = await db.collection("user").findOne({ _id: new ObjectId(userId) }, { projection: { achievementShowcase: 1 } });
  return Array.isArray(doc?.achievementShowcase) ? doc.achievementShowcase.filter((id: unknown) => typeof id === "string") : [];
}

export async function setAchievementShowcase(userId: string, achievementIds: string[]): Promise<void> {
  if (!ObjectId.isValid(userId)) return;
  await db
    .collection("user")
    .updateOne(
      { _id: new ObjectId(userId) },
      achievementIds.length > 0 ? { $set: { achievementShowcase: achievementIds } } : { $unset: { achievementShowcase: "" } },
    );
}
