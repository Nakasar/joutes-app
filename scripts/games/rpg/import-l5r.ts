/**
 * Import du catalogue de La Légende des Cinq Anneaux, jeu de rôle, cinquième
 * édition (Roll & Keep) : Fantasy Flight Games en 2018, Edge Studio depuis.
 * VF et VO.
 *
 * Même source que Star Wars : le catalogue d'Edge (voir `edge-catalog.ts`),
 * dont les références `ESL5R…` ne diffèrent que par la langue.
 *
 * *Aventures à Rokugan*, l'adaptation d'Edge aux règles de D&D 5e, n'en fait
 * pas partie : c'est un autre jeu, sous d'autres références (`ESAIR…`), qui
 * n'est pas importé ici.
 *
 * ## Usage (depuis la racine du dépôt)
 *
 *   node --conditions=react-server --import ./scripts/ts-paths-hook.mjs \
 *     scripts/games/rpg/import-l5r.ts [--dry-run] [--force] \
 *     [--game l5r] [--refresh-images] [--skip-barcodes]
 */
import { argValue, importProducts, resolveGameId } from "../product-import.ts";
import { readEdgeCatalog } from "./edge-catalog.ts";
import { buildEdgeProducts } from "./edge-products.ts";
import { addPhilibertBarcodes } from "./philibert-barcodes.ts";
import { reportBuild } from "./report.ts";

const BLOB_PREFIX = "products/l5a-jdr";

async function main() {
  const args = process.argv.slice(2);
  const slug = argValue(args, "--game") ?? "l5r";
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const refreshImages = args.includes("--refresh-images");

  const gameId = await resolveGameId(slug);
  console.info(`Jeu « ${slug} » (${gameId}).`);

  console.info("Lecture du catalogue d'Edge Studio (fr.edge-studio.net et www.edge-studio.net)...");
  const { sheets, failed } = await readEdgeCatalog();

  const build = buildEdgeProducts(sheets, {
    skuPrefixes: ["L5R"],
    // Une seule ligne : la gamme n'a pas de barre par ligne à afficher.
    lineOf: () => ({
      setCode: "L5R",
      names: { FR: "La Légende des Cinq Anneaux", EN: "Legend of the Five Rings" },
    }),
    blobPrefix: BLOB_PREFIX,
  });
  reportBuild(build, failed);
  await addPhilibertBarcodes(build.products, {
    // Philibert range la VF et la VO de L5A dans le même rayon.
    shelves: { "la-legende-des-cinq-anneaux": "both" },
    rangeWords: ["la legende des cinq anneaux", "legend of the five rings"],
  }, args);

  await importProducts({ gameId, products: build.products, blobPrefix: BLOB_PREFIX, dryRun, force, refreshImages });
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
