/**
 * Import du catalogue de L'Appel de Cthulhu, jeu de rôle.
 *
 * La septième édition de Chaosium est publiée en français par Edge Studio
 * depuis la fin de Sans Détour : elle se lit dans le catalogue d'Edge (voir
 * `edge-catalog.ts`), sous trois préfixes de référence — `CTH` (la gamme),
 * `CMT` et `CTMT` (la collection « Cthulhu Mythos »). Edge ne publie que la VF
 * de cette gamme : les livres y sont tous « en VF seulement ».
 *
 * Les éditions de Sans Détour (v6 et v7) et la VO de Chaosium n'ont pas de
 * catalogue lisible en ligne : elles ne sont pas importées ici.
 *
 * ## Usage (depuis la racine du dépôt)
 *
 *   node --conditions=react-server --import ./scripts/ts-paths-hook.mjs \
 *     scripts/games/rpg/import-cthulhu.ts [--dry-run] [--force] \
 *     [--game appel-de-cthulhu] [--refresh-images] [--skip-barcodes]
 */
import { argValue, importProducts, resolveGameId } from "../product-import.ts";
import { readEdgeCatalog } from "./edge-catalog.ts";
import { buildEdgeProducts } from "./edge-products.ts";
import { addPhilibertBarcodes } from "./philibert-barcodes.ts";
import { reportBuild } from "./report.ts";

const BLOB_PREFIX = "products/appel-de-cthulhu";

/** Ligne de l'édition d'Edge : les éditions de Sans Détour auront la leur. */
export const EDGE_CTHULHU_LINE = {
  setCode: "Chaosium/Edge 7e",
  names: { FR: "L'Appel de Cthulhu", EN: "Call of Cthulhu" },
};

async function main() {
  const args = process.argv.slice(2);
  const slug = argValue(args, "--game") ?? "appel-de-cthulhu";
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const refreshImages = args.includes("--refresh-images");

  const gameId = await resolveGameId(slug);
  console.info(`Jeu « ${slug} » (${gameId}).`);

  console.info("Lecture du catalogue d'Edge Studio (fr.edge-studio.net et www.edge-studio.net)...");
  const { sheets, failed } = await readEdgeCatalog();

  const build = buildEdgeProducts(sheets, {
    skuPrefixes: ["CTH", "CMT", "CTMT"],
    lineOf: () => EDGE_CTHULHU_LINE,
    blobPrefix: BLOB_PREFIX,
  });
  reportBuild(build, failed);
  await addPhilibertBarcodes(build.products, {
    shelves: { "appel-de-cthulhu": "FR", "call-of-cthulhu": "EN" },
    rangeWords: ["l appel de cthulhu", "call of cthulhu"],
  }, args);

  await importProducts({ gameId, products: build.products, blobPrefix: BLOB_PREFIX, dryRun, force, refreshImages });
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
