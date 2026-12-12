import { generateObject, type FilePart, type ImagePart } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { describeTemplateForAi } from "./describe.ts";
import { templateBodySchema, validateTemplate, type TemplateBody, type TemplateIssue } from "./template.ts";

/**
 * L'import par IA (Joutes Expert) : une photo ou un PDF de fiche remplie
 * devient des valeurs ; un PDF de fiche vierge devient un brouillon de modèle.
 * Rien n'est écrit ici : l'appelant montre le résultat avant de l'enregistrer.
 */

export const MAX_IMPORT_FILES = 4;
/** En caractères d'URL data:, toutes pièces confondues (12 Mo de fichier en base64, avec les en-têtes). */
export const MAX_IMPORT_LENGTH = 17_000_000;
const MODEL = "gpt-5.4-mini";

export type ImportFile = { dataUrl: string };

export class SheetImportError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "SheetImportError";
    this.status = status;
  }
}

function parts(files: ImportFile[]): (ImagePart | FilePart)[] {
  if (!files.length) throw new SheetImportError("Aucun fichier fourni.");
  if (files.length > MAX_IMPORT_FILES) throw new SheetImportError(`${MAX_IMPORT_FILES} fichiers au plus.`);
  if (files.reduce((sum, file) => sum + file.dataUrl.length, 0) > MAX_IMPORT_LENGTH) throw new SheetImportError("Les fichiers sont trop volumineux (12 Mo au plus).");
  return files.map(({ dataUrl }) => {
    const match = /^data:([a-z]+\/[a-z0-9.+-]+);base64,(.+)$/i.exec(dataUrl);
    if (!match) throw new SheetImportError("Fichier illisible.");
    const [, mediaType, data] = match;
    if (mediaType === "application/pdf") return { type: "file", data, mediaType } satisfies FilePart;
    if (["image/jpeg", "image/png", "image/webp"].includes(mediaType)) return { type: "image", image: dataUrl } satisfies ImagePart;
    throw new SheetImportError("Formats acceptés : JPG, PNG, WebP ou PDF.");
  });
}

const valuesAnswer = z.object({
  /** Un objet JSON { clé: valeur } ; une chaîne, parce que les clés dépendent du modèle. */
  valuesJson: z.string(),
  /** Ce qui était sur la fiche et n'a trouvé aucune place. */
  unplaced: z.array(z.string()),
});

export async function readSheetValues(body: TemplateBody, files: ImportFile[]): Promise<{ values: Record<string, unknown>; unplaced: string[] }> {
  const prompt = `Tu lis une fiche de personnage de jeu de rôle remplie (photo ou PDF) et tu en recopies les valeurs dans le modèle de fiche ci-dessous.
Réponds avec valuesJson : un objet JSON dont les clés sont celles du modèle et les valeurs ont la forme indiquée.
- Ne remplis que ce qui est lisible sur la fiche ; n'invente rien et laisse de côté les champs calculés.
- Garde les textes dans leur langue d'origine.
- Ce qui est écrit sur la fiche sans place dans le modèle va dans unplaced, une entrée courte par élément.

Modèle :
${describeTemplateForAi(body)}`;
  const result = await generateObject({
    model: openai(MODEL),
    schema: valuesAnswer,
    messages: [{ role: "user", content: [{ type: "text", text: prompt }, ...parts(files)] }],
  });
  let values: unknown;
  try {
    values = JSON.parse(result.object.valuesJson);
  } catch {
    throw new SheetImportError("La lecture n'a rien donné d'exploitable : réessayez avec une image plus nette.", 502);
  }
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new SheetImportError("La lecture n'a rien donné d'exploitable.", 502);
  return { values: values as Record<string, unknown>, unplaced: result.object.unplaced.slice(0, 40).map((item) => item.slice(0, 200)) };
}

const TEMPLATE_FORMAT = `Format d'un modèle (JSON) :
{ "nameField": clé du champ texte du nom, "subtitleFields"?: [clés], "portraitField"?: clé d'un champ image,
  "tabs": [{ "key", "title", "sections": [{ "key", "title", "columns": 1 à 4, "fields": [champ…] }] }] }
Clés : minuscules, chiffres et _, commençant par une lettre, uniques dans tout le modèle.
Un champ a toujours "key", "label", "type", et peut avoir "span" (1 à 4 colonnes), "help".
Types :
- "text" (multiline?: booléen) ; "number" (min?, max?, formula?: formule) ; "checkbox" ; "select" (options: [texte], multiple?: booléen)
- "stat" (min?, max?, default?, mod?: formule du modificateur, ex. "floor((@force - 10) / 2)")
- "gauge" (max?: nombre ou formule, temp?: booléen pour des points temporaires, inverted?: booléen si la jauge monte avec les dégâts)
- "dots" (count: nombre ou formule) ; "percent" ; "dice" ; "track" (min, max)
- "table" (columns: [{ "key", "label", "type": "text" | "number" | "checkbox" | "select" }])
- "skills" (mode: "bonus" | "pool" | "percent", rows: [{ "key", "label", "stat"?: clé d'une caractéristique, "base"?: % de base }], custom?: booléen)
- "cards" (une liste d'entrées titre + texte : sorts, talents, dons) ; "image" (portrait)
Formules : @clé pour la valeur d'un champ, @clé.mod pour un modificateur ; + - * / ; floor, ceil, round, min, max, sum, if.`;

const templateAnswer = z.object({ name: z.string(), templateJson: z.string() });

export async function readSheetTemplate(files: ImportFile[]): Promise<{ name: string; body: TemplateBody; issues: TemplateIssue[] }> {
  const prompt = `Tu lis une fiche de personnage de jeu de rôle vierge (PDF ou photo) et tu en fais un modèle de fiche Joutes, rangé en grille.
Recopie toutes les zones à remplir, dans l'ordre et les regroupements de la fiche, avec ses libellés dans sa langue.
Utilise des formules quand la fiche indique un calcul simple (modificateur, total). Réponds avec name (le nom de la fiche) et templateJson.

${TEMPLATE_FORMAT}`;
  const result = await generateObject({
    model: openai(MODEL),
    schema: templateAnswer,
    messages: [{ role: "user", content: [{ type: "text", text: prompt }, ...parts(files)] }],
  });
  let raw: unknown;
  try {
    raw = JSON.parse(result.object.templateJson);
  } catch {
    throw new SheetImportError("La lecture n'a rien donné d'exploitable : réessayez avec un autre fichier.", 502);
  }
  const parsed = templateBodySchema.safeParse(raw);
  if (!parsed.success) throw new SheetImportError(`Le modèle lu est incomplet (${parsed.error.issues[0]?.message ?? "format"}) : réessayez.`, 502);
  return { name: result.object.name.trim().slice(0, 80) || "Modèle importé", body: parsed.data, issues: validateTemplate(parsed.data) };
}
