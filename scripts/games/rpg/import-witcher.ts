/**
 * Import du catalogue de The Witcher, jeu de rôle officiel (R. Talsorian
 * Games), dans sa version française publiée par Arkhane Asylum.
 *
 * La source est la page de gamme de la boutique d'Arkhane (voir
 * `arkhane-catalog.ts`). R. Talsorian n'a pas de catalogue lisible en ligne :
 * la VO n'est pas importée ici, elle se saisit depuis `/admin/products`.
 *
 * ## Usage (depuis la racine du dépôt)
 *
 *   node --conditions=react-server --import ./scripts/ts-paths-hook.mjs \
 *     scripts/games/rpg/import-witcher.ts [--dry-run] [--force] \
 *     [--game witcher-jdr] [--refresh-images]
 */
import { argValue, importProducts, resolveGameId } from "../product-import.ts";
import { buildArkhaneProducts, readArkhaneRange } from "./arkhane-catalog.ts";
import { reportBuild } from "./report.ts";

const BLOB_PREFIX = "products/witcher-jdr";

async function main() {
  const args = process.argv.slice(2);
  const slug = argValue(args, "--game") ?? "witcher-jdr";
  const dryRun = args.includes("--dry-run");
  const force = args.includes("--force");
  const refreshImages = args.includes("--refresh-images");

  const gameId = await resolveGameId(slug);
  console.info(`Jeu « ${slug} » (${gameId}).`);

  console.info("Lecture de la gamme The Witcher d'Arkhane Asylum...");
  const { sheets, failed } = await readArkhaneRange("The-Witcher");

  const build = buildArkhaneProducts(sheets, { setCode: "The Witcher", blobPrefix: BLOB_PREFIX });
  reportBuild(build, failed);

  await importProducts({ gameId, products: build.products, blobPrefix: BLOB_PREFIX, dryRun, force, refreshImages });
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
