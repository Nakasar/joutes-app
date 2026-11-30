import { slugSegment } from "@/lib/constants/card-ids";
import { RPG_ATTRIBUTES } from "@/lib/constants/rpg-products";
import type { ProductAttributeValue } from "@/lib/types/product";

/**
 * Attributs propres à **une** impression : la variante ne les reprend pas de
 * l'ouvrage standard. Un collector a son propre code-barres, sa propre
 * référence et souvent sa propre date de sortie.
 */
const OWN_ATTRIBUTES: readonly string[] = [
  RPG_ATTRIBUTES.isbn,
  RPG_ATTRIBUTES.ean,
  RPG_ATTRIBUTES.sku,
  RPG_ATTRIBUTES.releaseDate,
  RPG_ATTRIBUTES.variant,
];

export type VariantBase = {
  id: string;
  name: string;
  kind: string;
  setCode?: string;
  attributes: Record<string, ProductAttributeValue>;
};

/**
 * Ce qu'une variante reprend de l'impression dont elle dérive : nom, ligne,
 * type et attributs, moins ceux qui n'appartiennent qu'à une impression. Elle
 * partage l'ouvrage (`work`) du standard, ou, s'il n'en a pas, l'identifiant
 * du standard, qui devient alors l'ouvrage des deux (`baseNeedsWork`).
 */
export function variantDraft(base: VariantBase): {
  name: string;
  kind: string;
  setCode?: string;
  attributes: Record<string, ProductAttributeValue>;
  baseNeedsWork: boolean;
} {
  const work = base.attributes[RPG_ATTRIBUTES.work];
  const hasWork = typeof work === "string" && work.length > 0;
  const attributes = Object.fromEntries(
    Object.entries(base.attributes).filter(([key]) => !OWN_ATTRIBUTES.includes(key))
  );
  attributes[RPG_ATTRIBUTES.work] = hasWork ? work : base.id;

  return { name: base.name, kind: base.kind, setCode: base.setCode, attributes, baseNeedsWork: !hasWork };
}

/** `ESOR202FR` + « Collector » → `ESOR202FR-collector`. */
export function variantProductId(baseId: string, variant: string): string {
  const slug = slugSegment(variant, 30);
  return slug ? `${baseId}-${slug}` : "";
}
