import "server-only";

import { z } from "zod";
import { nanoid } from "nanoid";
import { ObjectId } from "mongodb";
import { generateObject } from "ai";
import { openai } from "@ai-sdk/openai";
import { locales, localeLabels, type Locale } from "@/i18n/config";
import { getAllCardNamesById } from "@/lib/db/cards";
import { getCardGlossary } from "@/lib/db/card-translations";
import { getGameById } from "@/lib/db/games";
import { extractBracketedMentions } from "@/lib/errata-markdown";
import { createCardMentionBracketer } from "@/lib/loop-markdown";
import { getRulesTermTranslations } from "@/lib/rules/riftbound";
import { vocabularyInstructions, vocabularyPairs, type VocabularySeed } from "@/lib/translation/vocabulary";
import type { DailyPart, DailyQuestion, DailyTranslation } from "./types";

/**
 * L'IA du quiz du jour : convertir un ruling en question, et traduire une
 * question. Tout ce qu'elle produit passe par la relecture d'un admin (statut
 * « à relire », traductions marquées « IA »).
 */

const MODEL = "gpt-5.4-mini";

const CONVERT_PROMPT = `You turn a trading card game ruling (often a "question of the day" with its answer) into a daily rules question for judges and players.

Produce:
- title: a short title (max 8 words), in the language of the ruling.
- situation: the game situation, in Markdown, written so that a player can answer without reading the ruling. Describe the board, the cards involved and what happens. Never give away the answer.
- parts: one or more questions about that situation. Usually one; several only when the ruling answers several distinct points.
  - type "boolean" for a yes/no question (set correctBoolean),
  - "single" when exactly one of several options is right, "multiple" when several are (options: 2 to 5 plausible options, correctOptionIndexes: 0-based positions of the right ones),
  - "number" for a numeric answer (correctNumber),
  - "text" for a short word answer (correctText; several accepted spellings separated by "|").
  Set to null every field that does not apply to the type.
- explanation: why the answer is what it is, in Markdown, citing the rules the ruling cites. This is shown after the player answers.
- ruleRefs: the rule numbers cited, as written ("CR 466.2", "TR 602.1"). Empty if none.
- difficulty: 1 (easy), 2 (medium) or 3 (hard), for a player who knows the basic rules.

Copy the names of cards, keywords and rules exactly as the ruling spells them, without brackets. Do not invent rules the ruling does not give: if it leaves a point open, do not ask about it.`;

const convertSchema = z.object({
  title: z.string(),
  situation: z.string(),
  parts: z.array(
    z.object({
      type: z.enum(["boolean", "single", "multiple", "number", "text"]),
      prompt: z.string(),
      options: z.array(z.string()).nullable(),
      correctOptionIndexes: z.array(z.number().int()).nullable(),
      correctBoolean: z.boolean().nullable(),
      correctNumber: z.number().nullable(),
      correctText: z.string().nullable(),
    })
  ),
  explanation: z.string(),
  ruleRefs: z.array(z.string()),
  difficulty: z.number().int(),
});

export type ConvertedQuestion = Pick<DailyQuestion, "title" | "situation" | "parts" | "explanation" | "ruleRefs" | "difficulty">;

async function annotator(gameId: string): Promise<(text: string) => string> {
  if (!ObjectId.isValid(gameId)) return (text) => text;
  const names = (await getAllCardNamesById(new ObjectId(gameId))).map((card) => card.name);
  return createCardMentionBracketer(names);
}

export async function convertRuling(ruling: { details: string; cardNames: string[] }, gameId: string): Promise<ConvertedQuestion> {
  const { object } = await generateObject({
    model: openai(MODEL),
    schema: convertSchema,
    messages: [
      { role: "system", content: CONVERT_PROMPT },
      { role: "user", content: `Cards concerned: ${ruling.cardNames.join(", ") || "unknown"}\n\nRuling:\n${ruling.details}` },
    ],
  });
  const annotate = await annotator(gameId);
  const parts: DailyPart[] = object.parts.slice(0, 6).map((part) => {
    const id = nanoid(10);
    const base = { id, type: part.type, prompt: annotate(part.prompt) } as DailyPart;
    switch (part.type) {
      case "boolean":
        return { ...base, correctBoolean: part.correctBoolean ?? true };
      case "number":
        return { ...base, correctNumber: part.correctNumber ?? 0 };
      case "text":
        return { ...base, correctText: part.correctText ?? "" };
      default: {
        const options = (part.options ?? []).slice(0, 12).map((text) => ({ id: nanoid(8), text: annotate(text) }));
        const indexes = (part.correctOptionIndexes ?? []).filter((index) => index >= 0 && index < options.length);
        const correct = (part.type === "single" ? indexes.slice(0, 1) : indexes).map((index) => options[index].id);
        return { ...base, options, correctOptionIds: correct };
      }
    }
  });
  return {
    title: object.title.slice(0, 200),
    situation: annotate(object.situation),
    parts,
    explanation: annotate(object.explanation),
    ruleRefs: object.ruleRefs.slice(0, 10).map((ref) => ref.slice(0, 80)),
    difficulty: (Math.min(3, Math.max(1, object.difficulty)) as 1 | 2 | 3) ?? 2,
  };
}

const translateSchema = z.object({
  title: z.string(),
  situation: z.string(),
  explanation: z.string(),
  parts: z.array(z.object({ prompt: z.string(), options: z.array(z.string()).nullable(), correctText: z.string().nullable() })),
});

/**
 * Le vocabulaire officiel du jeu entre les deux langues : le glossaire de
 * traduction des cartes (/admin/translations/glossary : mots-clés, types,
 * domaines, termes de règles) et, pour Riftbound en français, les termes des
 * règles officielles importées.
 */
async function gameVocabulary(gameId: string, source: Locale, target: Locale): Promise<string> {
  if (!ObjectId.isValid(gameId)) return "";
  const id = new ObjectId(gameId);
  const game = await getGameById(gameId);
  const langs = [source, target].filter((lang) => lang !== "en");
  const glossaries = Object.fromEntries(await Promise.all(langs.map(async (lang) => [lang, await getCardGlossary(id, lang)] as const)));
  const seeds: Record<string, VocabularySeed[]> =
    game?.slug === "riftbound" ? Object.fromEntries(langs.filter((lang) => lang === "fr").map((lang) => [lang, getRulesTermTranslations(lang)])) : {};
  const pairs = vocabularyPairs(source, target, glossaries, seeds);
  return vocabularyInstructions(pairs, { source: localeLabels[source], target: localeLabels[target] });
}

/** Les noms de cartes cités entre crochets dans les textes : eux ne se traduisent pas. */
async function citedCardNames(gameId: string, texts: string[]): Promise<string[]> {
  const mentions = [...new Set(texts.flatMap((text) => extractBracketedMentions(text)))];
  if (mentions.length === 0 || !ObjectId.isValid(gameId)) return [];
  const names = new Set((await getAllCardNamesById(new ObjectId(gameId))).map((card) => card.name.toLowerCase()));
  return mentions.filter((mention) => names.has(mention.toLowerCase()));
}

/**
 * Traduit une question dans une langue. Les noms de cartes restent tels
 * quels, entre crochets ou non : ils renvoient au catalogue, qui a ses propres
 * traductions. Les mots-clés, types et termes de règles suivent le vocabulaire
 * officiel du jeu (`gameVocabulary`).
 */
export async function translateQuestion(
  question: Pick<DailyQuestion, "gameId" | "title" | "situation" | "explanation" | "parts" | "originalLang">,
  lang: Locale
): Promise<DailyTranslation> {
  const source = {
    title: question.title,
    situation: question.situation,
    explanation: question.explanation,
    parts: question.parts.map((part) => ({
      prompt: part.prompt,
      options: part.options?.map((option) => option.text) ?? null,
      correctText: part.type === "text" ? part.correctText ?? null : null,
    })),
  };
  const texts = [source.title, source.situation, source.explanation, ...source.parts.flatMap((part) => [part.prompt, ...(part.options ?? [])])];
  const [vocabulary, cardNames] = await Promise.all([
    gameVocabulary(question.gameId, question.originalLang, lang),
    citedCardNames(question.gameId, texts),
  ]);
  const system = [
    `Translate this trading card game rules question from ${localeLabels[question.originalLang]} to ${localeLabels[lang]}. Keep the Markdown and keep the same number of parts and options in the same order. For correctText, keep the "|" separators between accepted answers. Return null where the source has null.`,
    `Card names are never translated: keep them exactly as written, with their square brackets when they have some, and also where they appear without brackets (in the title for instance).${cardNames.length > 0 ? ` The card names in this question: ${cardNames.join("; ")}.` : ""}${
      vocabulary
        ? " Other bracketed texts are keywords: translate their name with the official vocabulary below and keep the brackets and their value."
        : " Keep every other bracketed text (keywords) exactly as it is."
    }`,
    vocabulary ||
      "Use the official rules vocabulary of the game in the target language when you know it, and keep a term in the source language rather than inventing a translation.",
  ].join("\n\n");
  const { object } = await generateObject({
    model: openai(MODEL),
    schema: translateSchema,
    messages: [
      { role: "system", content: system },
      { role: "user", content: JSON.stringify(source) },
    ],
  });
  const parts: DailyTranslation["parts"] = {};
  question.parts.forEach((part, index) => {
    const translated = object.parts[index];
    if (!translated) return;
    parts[part.id] = {
      prompt: translated.prompt,
      ...(part.options && translated.options
        ? { options: Object.fromEntries(part.options.map((option, i) => [option.id, translated.options?.[i] ?? option.text])) }
        : {}),
      ...(part.type === "text" && translated.correctText ? { correctText: translated.correctText } : {}),
    };
  });
  return {
    lang,
    status: "ai",
    title: object.title.slice(0, 200),
    situation: object.situation,
    explanation: object.explanation,
    parts,
    updatedAt: new Date(),
  };
}

/** Les langues du site autres que la langue d'origine. */
export function otherLocales(originalLang: Locale): Locale[] {
  return locales.filter((lang) => lang !== originalLang);
}
