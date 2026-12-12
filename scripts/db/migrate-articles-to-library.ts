/**
 * Fait des articles du profil des Guides de la librairie :
 * `npm run library:migrate-articles`.
 *
 *   npm run library:migrate-articles -- --dry-run   compte et liste, sans rien écrire
 *
 * Chaque article (`userContents`, genre `article`) devient une ressource
 * `library-resources` de type Guide, qui garde son identifiant d'origine
 * (`legacyContentId`) : l'ancienne adresse `/users/<tag>?article=<id>` mène
 * ainsi au Guide. L'article est ensuite retiré du profil, après une copie
 * de sauvegarde dans `userContents-migrated-articles`, et ses signalements en
 * attente suivent le Guide. Les vidéos et les replays ne bougent pas.
 *
 * Idempotent, et sûr si deux exécutions se croisent : le Guide se crée par
 * un upsert sur `legacyContentId` (index unique), un article déjà recopié
 * n'est que retiré. La base visée est
 * celle de `MONGODB_URI`, lue dans l'environnement ou dans `.env.local` / `.env`.
 */

import db from "../../lib/mongodb.ts";
import { articleToResource, type LegacyArticle } from "../../lib/library/legacy-articles.ts";

const dryRun = process.argv.includes("--dry-run");

async function main() {
  const contents = db.collection<LegacyArticle>("userContents");
  const resources = db.collection("library-resources");
  const backup = db.collection<LegacyArticle>("userContents-migrated-articles");
  const reports = db.collection("reports");
  const now = new Date();

  let seen = 0;
  let created = 0;
  let skipped = 0;
  for await (const article of contents.find({ kind: "article" })) {
    seen += 1;
    const existing = await resources.findOne({ legacyContentId: article._id }, { projection: { _id: 1 } });
    const doc = existing ? null : articleToResource(article, now);
    if (!existing && !doc) {
      skipped += 1;
      console.log(`${article._id} : auteur illisible, article laissé en place`);
      continue;
    }
    if (seen <= 20) {
      console.log(`${article._id} : « ${article.title} » (${article.visibility})${existing ? " déjà recopié" : ""}`);
    }
    if (dryRun) continue;
    if (doc) {
      const { _id, ...fields } = doc;
      const result = await resources.updateOne(
        { legacyContentId: article._id },
        { $setOnInsert: { _id, ...fields } },
        { upsert: true },
      );
      if (result.upsertedCount > 0) created += 1;
    }
    const guide = await resources.findOne({ legacyContentId: article._id }, { projection: { _id: 1 } });
    if (!guide) continue;
    await backup.replaceOne({ _id: article._id }, article, { upsert: true });
    await reports.updateMany(
      { contentType: "user-content", contentId: article._id.toString() },
      { $set: { contentType: "library-resource", contentId: guide._id.toString() } },
    );
    await contents.deleteOne({ _id: article._id });
  }

  console.log(
    dryRun
      ? `${seen} article(s) à recopier (rien écrit).`
      : `${seen} article(s) lus, ${created} Guide(s) créés, ${skipped} laissé(s) en place.`
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
