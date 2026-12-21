import type { DeckCheckIdentity } from "./compare";
import { normalizeCardName } from "./names";

export type CatalogCard = {
  name?: string;
  title?: string;
  subtitle?: string;
  subname?: string;
  englishName?: string;
  lang?: string;
  token?: boolean;
  translations?: Record<string, { name?: string } | undefined>;
};

/**
 * Réduit les fiches du catalogue à une identité par carte, rééditions et
 * variantes confondues, avec tous les noms sous lesquels elle se présente.
 */
export function cardIdentities(cards: CatalogCard[]): DeckCheckIdentity[] {
  const byKey = new Map<string, DeckCheckIdentity>();
  for (const card of cards) {
    if (card.token || !card.name) continue;
    // Cyberpunk range le sous-titre à part (`subname`) : deux cartes du même
    // nom mais de sous-titres différents sont deux cartes (règle 3.20).
    const primary = card.subname ? `${card.name}, ${card.subname}` : card.englishName || card.name;
    const key = normalizeCardName(primary);
    if (!key) continue;

    const aliases = [
      // Le nom seul d'une carte à sous-titre désignerait aussi ses homonymes :
      // le titre seul reste reconnu par l'index des titres (`cardTitleOf`).
      card.subname ? undefined : card.name,
      card.englishName,
      card.title && card.subtitle ? `${card.title}, ${card.subtitle}` : card.title,
      ...Object.values(card.translations ?? {}).map((t) => t?.name),
    ].filter((alias): alias is string => typeof alias === "string" && alias.trim().length > 0);

    const identity = byKey.get(key);
    if (identity) {
      for (const alias of aliases) if (!identity.aliases.includes(alias)) identity.aliases.push(alias);
    } else {
      byKey.set(key, { key, name: primary, aliases: [...new Set(aliases)] });
    }
  }

  return [...byKey.values()];
}
