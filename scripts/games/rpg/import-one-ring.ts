/**
 * Import du catalogue de L'Anneau Unique, jeu de rôle, deuxième édition (Free
 * League, 2022), publiée en français par Edge Studio. La version adaptée aux
 * règles de D&D 5e n'en fait pas partie.
 *
 * La source est le catalogue d'Edge (voir `edge-catalog.ts`), sous le préfixe
 * `OR2`. Edge ne publie que la VF de cette gamme ; Free League n'a pas de
 * catalogue lisible en ligne, la VO n'est donc pas importée ici.
 *
 * ## Usage (depuis la racine du dépôt)
 *
 *   node --conditions=react-server --import ./scripts/ts-paths-hook.mjs \
 *     scripts/games/rpg/import-one-ring.ts [--dry-run] [--force] \
 *     [--game anneau-unique] [--refresh-images] [--skip-barcodes]
 */
import { argValue, importProducts, resolveGameId } from "../product-import.ts";
import { readEdgeCatalog } from "./edge-catalog.ts";
import { buildEdgeProducts } from "./edge-products.ts";
import { addPhilibertBarcodes } from "./philibert-barcodes.ts";
import { reportBuild } from "./report.ts";

const BLOB_PREFIX = "products/anneau-unique";

async function main() {
  const args = process.argv.slice(2);
  const slug = argValue(args, "--game") ?? "anneau-unique";
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const refreshImages = args.includes("--refresh-images");

  const gameId = await resolveGameId(slug);
  console.info(`Jeu « ${slug} » (${gameId}).`);

  console.info("Lecture du catalogue d'Edge Studio (fr.edge-studio.net et www.edge-studio.net)...");
  const { sheets, failed } = await readEdgeCatalog();

  const build = buildEdgeProducts(sheets, {
    // `OR2` : la deuxième édition, la seule qu'Edge publie.
    skuPrefixes: ["OR"],
    lineOf: () => ({ setCode: "2e édition", names: { FR: "L'Anneau Unique", EN: "The One Ring" } }),
    blobPrefix: BLOB_PREFIX,
  });
  reportBuild(build, failed);
  await addPhilibertBarcodes(build.products, {
    shelves: { "l-anneau-unique": "FR", "2eme-edition": "FR", "the-one-ring": "EN" },
    rangeWords: ["l anneau unique", "the one ring"],
  }, args);

  await importProducts({ gameId, products: build.products, blobPrefix: BLOB_PREFIX, dryRun, force, refreshImages });
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
