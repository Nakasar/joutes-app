import type { ImportedProduct } from "../product-import.ts";
import { RPG_ATTRIBUTES } from "../../../lib/constants/rpg-products.ts";

/**
 * Bilan d'une lecture de catalogue de jeu de rôle, avant écriture : ce qui sera
 * importé, par ligne, catégorie et langue, et ce qui ne le sera pas — nommé,
 * pour être saisi à la main.
 */
export function reportBuild(
  build: { products: ImportedProduct[]; untyped?: string[]; frOnly?: string[]; enOnly?: string[] },
  failed: string[] = []
): void {
  const count = (key: (product: ImportedProduct) => string) => {
    const counts = new Map<string, number>();
    for (const product of build.products) {
      const value = key(product);
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
    return [...counts].sort(([a], [b]) => a.localeCompare(b)).map(([value, n]) => `${n} ${value}`).join(", ");
  };
  const attribute = (name: string) => (product: ImportedProduct) => String(product.attributes?.[name] ?? "—");

  console.info(`${build.products.length} produits.`);
  console.info(`  par ligne : ${count((product) => product.setCode)}`);
  console.info(`  par catégorie : ${count(attribute(RPG_ATTRIBUTES.category))}`);
  console.info(`  par langue : ${count(attribute(RPG_ATTRIBUTES.lang))}`);

  const noImage = build.products.filter((product) => !product.sourceImage).map((product) => product.id);
  if (noImage.length > 0) console.info(`  sans image à la source : ${noImage.join(", ")}`);
  if (build.frOnly?.length) console.info(`  en VF seulement chez la source : ${build.frOnly.join(", ")}`);
  if (build.enOnly?.length) console.info(`  en VO seulement chez la source : ${build.enOnly.join(", ")}`);
  if (build.untyped?.length) {
    console.info(`  ignorés, type illisible (à saisir dans /admin/products) : ${build.untyped.join(", ")}`);
  }
  if (failed.length > 0) console.info(`  pages illisibles : ${failed.join(", ")}`);

  for (const product of build.products) {
    console.info(
      `    ${product.id.padEnd(14)} ${String(product.attributes?.[RPG_ATTRIBUTES.lang] ?? "").padEnd(2)} ` +
        `${String(product.attributes?.[RPG_ATTRIBUTES.category] ?? "").padEnd(18)} ${product.name}`
    );
  }
}
