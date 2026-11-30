/**
 * Import du catalogue du jeu de rôle Star Wars de Fantasy Flight Games, repris
 * par Edge Studio : Aux confins de l'Empire, L'Ère de la Rébellion, Force et
 * Destinée, et les livres communs aux trois lignes. VF et VO.
 *
 * La source est le catalogue d'Edge (voir `edge-catalog.ts`) : ses deux sites
 * publient chaque livre sous une référence qui ne diffère que par la langue
 * (`ESSWE07EN` / `ESSWE07FR`). Le préfixe de la référence donne la ligne :
 *
 * | Préfixe | Ligne |
 * | --- | --- |
 * | `SWE` | Aux confins de l'Empire (Edge of the Empire) |
 * | `SWA` | L'Ère de la Rébellion (Age of Rebellion) |
 * | `SWF` | Force et Destinée (Force and Destiny) |
 * | `SWR` | livres communs : ères, dés, Le Réveil de la Force |
 *
 * Ce que le catalogue d'Edge ne publie pas — des livres de l'ère FFG jamais
 * réimprimés, les paquets de cartes de spécialisation — n'est pas importé : il
 * se saisit depuis `/admin/products`, où la saisie survit aux exécutions
 * suivantes.
 *
 * ## Usage (depuis la racine du dépôt)
 *
 *   node --conditions=react-server --import ./scripts/ts-paths-hook.mjs \
 *     scripts/games/rpg/import-star-wars.ts [--dry-run] [--force] \
 *     [--game sw-rpg] [--refresh-images] [--skip-barcodes]
 *
 * Les options sont celles de tous les imports de produits (voir
 * `scripts/games/legion/import-products.ts`).
 */
import { argValue, importProducts, resolveGameId } from "../product-import.ts";
import { readEdgeCatalog } from "./edge-catalog.ts";
import { buildEdgeProducts, type EdgeLine } from "./edge-products.ts";
import { addPhilibertBarcodes } from "./philibert-barcodes.ts";
import { reportBuild } from "./report.ts";

const BLOB_PREFIX = "products/star-wars-jdr";

const LINES: Record<string, EdgeLine> = {
  SWE: { setCode: "Aux confins de l'Empire", names: { FR: "Aux confins de l'Empire", EN: "Edge of the Empire" } },
  SWA: { setCode: "L'Ère de la Rébellion", names: { FR: "L'Ère de la Rébellion", EN: "Age of Rebellion" } },
  SWF: { setCode: "Force et Destinée", names: { FR: "Force et Destinée", EN: "Force and Destiny" } },
  SWR: { setCode: "Livres communs", names: { FR: "Star Wars", EN: "Star Wars" } },
};

async function main() {
  const args = process.argv.slice(2);
  const slug = argValue(args, "--game") ?? "sw-rpg";
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const refreshImages = args.includes("--refresh-images");

  const gameId = await resolveGameId(slug);
  console.info(`Jeu « ${slug} » (${gameId}).`);

  console.info("Lecture du catalogue d'Edge Studio (fr.edge-studio.net et www.edge-studio.net)...");
  const { sheets, failed } = await readEdgeCatalog();

  const build = buildEdgeProducts(sheets, {
    skuPrefixes: ["SW"],
    lineLetters: "AEFR",
    lineOf: (work) => LINES[work.slice(0, 3)] ?? LINES.SWR,
    blobPrefix: BLOB_PREFIX,
  });
  reportBuild(build, failed);
  await addPhilibertBarcodes(build.products, {
    shelves: {
      "star-wars": "both",
      "aux-confins-de-l-empire": "FR",
      "l-ere-de-la-rebellion": "FR",
      "force-et-destinee": "FR",
    },
    rangeWords: ["star wars"],
    lineNames: Object.fromEntries(
      Object.values(LINES).map((line) => [line.setCode, [line.names.FR, line.names.EN]])
    ),
  }, args);

  await importProducts({ gameId, products: build.products, blobPrefix: BLOB_PREFIX, dryRun, force, refreshImages });
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
