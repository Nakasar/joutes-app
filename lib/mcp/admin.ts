/**
 * Les textes et les fusions des outils MCP d'administration (`admin_*`).
 *
 * Module pur, sans base ni Next : ce que les outils écrivent pour le modèle,
 * et la manière dont une modification partielle se pose sur la fiche
 * existante, se testent ici (`admin.test.ts`).
 */

export type AttributeValue = string | number | boolean | string[];

/**
 * Les attributs d'une fiche après une modification partielle : ceux qu'on
 * donne remplacent ou s'ajoutent, ceux qu'on nomme dans `remove` partent, les
 * autres restent.
 *
 * Les écrans d'administration renvoient la fiche entière, l'assistant non :
 * sans cette fusion, corriger un attribut effacerait tous les autres.
 */
export function mergeAttributes(
  existing: Record<string, AttributeValue> | undefined,
  set: Record<string, AttributeValue> | undefined,
  remove: readonly string[] | undefined,
): Record<string, AttributeValue> {
  const merged: Record<string, AttributeValue> = { ...(existing ?? {}), ...(set ?? {}) };
  for (const key of remove ?? []) {
    delete merged[key];
  }
  return merged;
}

export type GlossaryInputEntry = { en: string; value: string; reminder?: string };

/**
 * Les termes d'une catégorie du glossaire après l'ajout de quelques-uns.
 *
 * L'écran envoie la catégorie entière, qui remplace l'ancienne. L'assistant,
 * lui, donne souvent trois termes : par défaut ils se posent sur ceux qui
 * existent (même terme anglais = remplacé, sans tenir compte de la casse), et
 * `replace` revient au comportement de l'écran.
 */
export function mergeGlossaryEntries(
  existing: readonly GlossaryInputEntry[],
  incoming: readonly GlossaryInputEntry[],
  replace: boolean,
): GlossaryInputEntry[] {
  if (replace) return [...incoming];

  const key = (en: string) => en.trim().toLowerCase();
  const incomingByKey = new Map(incoming.map((entry) => [key(entry.en), entry]));
  const kept = existing.map((entry) => incomingByKey.get(key(entry.en)) ?? entry);
  const known = new Set(existing.map((entry) => key(entry.en)));
  const added = incoming.filter((entry) => !known.has(key(entry.en)));
  return [...kept, ...added];
}

/** Une valeur d'attribut, telle qu'on la lit dans une liste. */
export function formatAttributeValue(value: AttributeValue): string {
  return Array.isArray(value) ? value.join(", ") : String(value);
}

/** Les attributs d'une fiche, un par ligne. */
export function describeAttributes(attributes: Record<string, AttributeValue> | undefined): string {
  const entries = Object.entries(attributes ?? {});
  if (entries.length === 0) return "Attributs : aucun.";
  return ["Attributs :", ...entries.map(([key, value]) => `- ${key} : ${formatAttributeValue(value)}`)].join("\n");
}

export type ProductLine = {
  id: string;
  name: string;
  kind: string;
  setCode?: string;
  contentsCount?: number;
};

export function describeProductLine(product: ProductLine, kindLabel: string): string {
  const details = [kindLabel, product.setCode && `gamme ${product.setCode}`, product.contentsCount ? `${product.contentsCount} référence(s)` : null]
    .filter(Boolean)
    .join(", ");
  return `- ${product.name} — id \`${product.id}\` (${details})`;
}

export type ProductDetailText = ProductLine & {
  image?: string;
  contents: { productId: string; quantity: number }[];
  attributes: Record<string, AttributeValue>;
};

export function describeProduct(product: ProductDetailText, kindLabel: string): string {
  return [
    `**${product.name}** — id \`${product.id}\``,
    `Type : ${kindLabel}`,
    product.setCode ? `Gamme : ${product.setCode}` : null,
    product.image ? `Image : ${product.image}` : null,
    product.contents.length > 0
      ? `Contenu :\n${product.contents.map((line) => `- ${line.quantity} × \`${line.productId}\``).join("\n")}`
      : "Contenu : aucun (produit simple).",
    describeAttributes(product.attributes),
  ]
    .filter(Boolean)
    .join("\n");
}

export type ReportGroupText = {
  contentType: string;
  contentId: string;
  count: number;
  firstReportedAt: Date;
  lastReportedAt: Date;
  reasons: { reason?: string; createdAt: Date; reporter?: { id: string; label: string } }[];
  content: { exists: boolean; title: string; excerpt?: string; url?: string };
};

const day = (date: Date) => date.toISOString().slice(0, 10);

/** Un contenu signalé, avec ce qu'il faut pour décider. */
export function describeReportGroup(group: ReportGroupText, typeLabel: string, contentUrl?: string): string {
  const reasons = group.reasons
    .slice(0, 5)
    .map((reason) => `  - ${day(reason.createdAt)} par ${reason.reporter?.label ?? "un joueur"} : ${reason.reason?.trim() || "(sans motif)"}`);
  return [
    `- **${typeLabel}** « ${group.content.title} »${group.content.exists ? "" : " (déjà supprimé)"} — contentType \`${group.contentType}\`, contentId \`${group.contentId}\``,
    `  ${group.count} signalement(s), du ${day(group.firstReportedAt)} au ${day(group.lastReportedAt)}.`,
    group.content.excerpt ? `  Extrait : ${group.content.excerpt}` : null,
    contentUrl ? `  Lien : ${contentUrl}` : null,
    ...reasons,
    group.reasons.length > 5 ? `  - … et ${group.reasons.length - 5} autre(s).` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

export type ContributionText = {
  kind: string;
  id: string;
  title: string;
  detail?: string;
  excerpt?: string;
  publishedAt: Date;
};

export function describeContribution(item: ContributionText, kindLabel: string, author?: string, url?: string): string {
  return [
    `- ${item.publishedAt.toISOString().slice(0, 16).replace("T", " ")} · ${kindLabel}${item.detail ? ` (${item.detail})` : ""} : « ${item.title} »${author ? ` par ${author}` : ""}`,
    item.excerpt ? `  ${item.excerpt}` : null,
    url ? `  Lien : ${url}` : null,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Les messages d'une validation Zod, lisibles par le modèle. */
export function describeIssues(issues: readonly { path: readonly PropertyKey[]; message: string }[]): string {
  return issues.map((issue) => `${issue.path.map(String).join(".") || "valeur"} — ${issue.message}`).join(" ; ");
}
