import type { SheetField, TemplateBody } from "../template.ts";

/**
 * Les modèles officiels s'écrivent une fois, en deux langues : celles des
 * éditions que le catalogue suit (VF et VO). `L` porte les deux libellés ;
 * `localize` choisit.
 */
export type L = { fr: string; en: string };
export type OfficialLocale = "fr" | "en";

type Localizable<T> = T extends string ? string | L : T extends (infer U)[] ? Localizable<U>[] : T extends object ? { [K in keyof T]: Localizable<T[K]> } : T;

export type OfficialBody = Localizable<TemplateBody>;

const isL = (value: unknown): value is L =>
  typeof value === "object" && value !== null && !Array.isArray(value) && Object.keys(value).length === 2 && "fr" in value && "en" in value;

export function localize<T>(value: Localizable<T>, locale: OfficialLocale): T {
  if (isL(value)) return value[locale] as T;
  if (Array.isArray(value)) return value.map((item) => localize(item, locale)) as T;
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, localize(item as Localizable<unknown>, locale)])) as T;
  }
  return value as T;
}

export const l = (fr: string, en: string): L => ({ fr, en });

export type OfficialField = Localizable<SheetField>;
