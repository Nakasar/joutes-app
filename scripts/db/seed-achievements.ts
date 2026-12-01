/**
 * Pose les succès de la refonte : `npm run achievements:seed`.
 *
 *   npm run achievements:seed -- --dry-run   dit ce qui serait écrit, sans rien écrire
 *
 * 1. Crée les succès automatiques livrés avec Joutes (`BUILTIN_ACHIEVEMENTS`)
 *    qui manquent, retrouvés par leur clé. Un succès déjà là garde ses textes ;
 *    ses paliers ne sont remplacés que s'ils sont encore ceux d'une version
 *    précédente du catalogue (`previousThresholds`) : des seuils retouchés
 *    dans l'administration ne sont pas écrasés.
 * 2. Migre les 13 succès d'avant la refonte (`LEGACY_ACHIEVEMENTS`) : clé,
 *    famille, rang et points du barème. Les trois anniversaires deviennent
 *    automatiques. Leurs déblocages reçoivent le rang du succès.
 * 3. Range tout autre succès sans clé parmi les succès manuels.
 *
 * Aucun déblocage n'est accordé : pas d'attribution rétroactive (décision du
 * 2026-12-01). Idempotent. La base visée est celle de `MONGODB_URI`, lue dans
 * l'environnement ou dans `.env.local` / `.env`.
 */

import { ObjectId } from "mongodb";

import db from "../../lib/mongodb.ts";
import { BUILTIN_ACHIEVEMENTS, LEGACY_ACHIEVEMENTS } from "../../lib/achievements/metrics-catalog.ts";
import { ACHIEVEMENT_FAMILIES, familyOf, RANK_POINTS } from "../../lib/achievements/model.ts";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  const achievements = db.collection("achievements");
  const unlocks = db.collection("user-achievements");

  let created = 0;
  let retiered = 0;
  for (const builtin of BUILTIN_ACHIEVEMENTS) {
    const existing = await achievements.findOne({ key: builtin.key }, { projection: { _id: 1, tiers: 1 } });
    if (existing) {
      const current = JSON.stringify((existing.tiers ?? []).map((tier: { threshold: number }) => tier.threshold));
      const wanted = builtin.tiers.map((tier) => tier.threshold);
      const outdated = (builtin.previousThresholds ?? []).some((thresholds) => JSON.stringify(thresholds) === current);
      if (!outdated || JSON.stringify(wanted) === current) continue;
      retiered += 1;
      console.log(`↻ ${builtin.name} (${builtin.key}) : ${JSON.parse(current).join(" / ")} → ${wanted.join(" / ")}`);
      if (dryRun) continue;
      // Les déblocages déjà accordés restent : on ne retire jamais un succès gagné.
      await achievements.updateOne({ _id: existing._id }, { $set: { tiers: builtin.tiers, points: builtin.tiers[0].points } });
      continue;
    }
    created += 1;
    console.log(`+ ${builtin.name} (${builtin.key}, ${builtin.tiers.map((tier) => `${tier.rank} ${tier.threshold}`).join(" / ")})`);
    if (dryRun) continue;
    await achievements.insertOne({
      key: builtin.key,
      name: builtin.name,
      description: builtin.description,
      emblem: builtin.emblem,
      family: builtin.family,
      category: ACHIEVEMENT_FAMILIES[builtin.family].label,
      mode: "auto",
      metric: builtin.metric,
      tiers: builtin.tiers,
      points: builtin.tiers[0].points,
      isHidden: builtin.isHidden ?? false,
      isStatus: false,
      ...(builtin.season ? { season: builtin.season } : {}),
    });
  }

  let migrated = 0;
  for (const [id, legacy] of Object.entries(LEGACY_ACHIEVEMENTS)) {
    const doc = await achievements.findOne({ _id: new ObjectId(id) });
    if (!doc || doc.key) continue;
    migrated += 1;
    const points = doc.isStatus ? 0 : RANK_POINTS[legacy.rank];
    console.log(`~ ${doc.name} → ${legacy.key}, ${legacy.family}, ${legacy.rank}, ${points} pts${legacy.metric ? `, automatique (${legacy.metric} ≥ ${legacy.threshold})` : ""}`);
    if (dryRun) continue;
    await achievements.updateOne(
      { _id: doc._id },
      {
        $set: {
          key: legacy.key,
          family: legacy.family,
          rank: legacy.rank,
          points,
          ...(legacy.emblem && !doc.iconImage ? { emblem: legacy.emblem } : {}),
          ...(legacy.metric
            ? { mode: "auto", metric: legacy.metric, tiers: [{ rank: legacy.rank, threshold: legacy.threshold ?? 1, points }] }
            : { mode: "manual" }),
        },
      },
    );
    await unlocks.updateMany({ achievementId: id, rank: { $exists: false } }, { $set: { rank: legacy.rank, points } });
  }

  let others = 0;
  const unknown = await achievements.find({ key: { $exists: false }, _id: { $nin: Object.keys(LEGACY_ACHIEVEMENTS).map((id) => new ObjectId(id)) } }).toArray();
  for (const doc of unknown) {
    others += 1;
    const family = familyOf({ category: doc.category });
    console.log(`? ${doc.name} (${doc._id.toString()}) → manuel, ${family}`);
    if (dryRun) continue;
    await achievements.updateOne({ _id: doc._id }, { $set: { key: `manual.${doc._id.toString()}`, family, mode: "manual" } });
  }

  console.log(
    `${created} succès créé(s), ${retiered} aux paliers mis à jour, ${migrated} migré(s), ${others} autre(s) rangé(s) parmi les manuels${dryRun ? " (rien écrit)" : ""}.`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
