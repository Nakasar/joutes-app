/**
 * Import des livres de Dungeons & Dragons, révision 2024 (« D&D 2024 ») : les
 * trois livres de base, la boîte d'initiation, les suppléments, les mondes et
 * les aventures parus depuis le Player's Handbook 2024. VF et VO.
 *
 * La source est AideDD (voir `aidedd-catalog.ts`). Une VF et sa VO partagent
 * leur titre commun (`work`), le nom de la fiche AideDD : la collection compte
 * une fois un livre possédé dans les deux langues.
 *
 * ## Usage (depuis la racine du dépôt)
 *
 *   node --conditions=react-server --import ./scripts/ts-paths-hook.mjs \
 *     scripts/games/rpg/import-dnd.ts [--dry-run] [--force] \
 *     [--game dnd] [--refresh-images] [--skip-barcodes]
 */
import { argValue, importProducts, resolveGameId } from "../product-import.ts";
import { buildDndProducts, readAideddCatalog } from "./aidedd-catalog.ts";
import { addPhilibertBarcodes } from "./philibert-barcodes.ts";
import { reportBuild } from "./report.ts";

const BLOB_PREFIX = "products/dnd";

async function main() {
  const args = process.argv.slice(2);
  const slug = argValue(args, "--game") ?? "dnd";
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const refreshImages = args.includes("--refresh-images");

  const gameId = await resolveGameId(slug);
  console.info(`Jeu « ${slug} » (${gameId}).`);

  console.info("Lecture des livres D&D 5 sur AideDD (www.aidedd.org/dnd-5/livres/)...");
  const { books, failed } = await readAideddCatalog();

  const build = buildDndProducts(books, {
    setCode: "D&D 2024",
    blobPrefix: BLOB_PREFIX,
    today: new Date().toISOString().slice(0, 10),
  });
  reportBuild(build, failed);
  await addPhilibertBarcodes(build.products, {
    // Un seul rayon, VF et VO, 2014 et 2024 mêlés : un titre qui existe dans
    // les deux révisions sans porter « 2024 » ressemble autant aux deux fiches,
    // et n'en reçoit aucune.
    shelves: { "dungeons-dragons": "both" },
    rangeWords: ["dungeons dragons", "dungeons and dragons", "dd", "donjons dragons"],
    // Les éditions limitées (couverture alternative) et collector de la VO
    // ont leur propre fiche et leur propre ISBN : elles deviennent des variantes.
    variants: [
      { phrase: "limited edition", label: "Édition limitée", suffix: "Limited Edition" },
      { phrase: "collector s edition", label: "Collector", suffix: "Collector's Edition" },
    ],
  }, args);
  if (build.upcoming.length > 0) {
    console.info(`  pas encore sortis en VO, importés à une prochaine exécution : ${build.upcoming.join(", ")}`);
  }

  await importProducts({ gameId, products: build.products, blobPrefix: BLOB_PREFIX, dryRun, force, refreshImages });
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
