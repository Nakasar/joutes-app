import { z } from "zod";
import { locales } from "@/i18n/config";
import { DAILY_PART_TYPES, DAILY_QUESTION_STATUSES } from "./types";
import { isDay } from "./days";

const idSchema = z.string().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "Identifiant invalide");

const optionSchema = z.object({
  id: idSchema,
  text: z.string().trim().min(1, "Le texte de la proposition est requis").max(300),
});

export const dailyPartSchema = z
  .object({
    id: idSchema,
    type: z.enum(DAILY_PART_TYPES as [string, ...string[]]),
    prompt: z.string().trim().min(1, "La question est requise").max(1000),
    options: z.array(optionSchema).max(12).optional(),
    correctOptionIds: z.array(idSchema).max(12).optional(),
    correctBoolean: z.boolean().optional(),
    correctNumber: z.number().finite().optional(),
    correctText: z.string().max(300).optional(),
    cardIds: z.array(z.string().min(1).max(200)).max(30).optional(),
    correctCardIds: z.array(z.string().min(1).max(200)).max(200).optional(),
  })
  .superRefine((part, ctx) => {
    const issue = (message: string, path: string) => ctx.addIssue({ code: "custom", message, path: [path] });
    if (part.type === "single" || part.type === "multiple") {
      const options = part.options ?? [];
      const correct = part.correctOptionIds ?? [];
      if (options.length < 2) issue("Au moins 2 propositions", "options");
      if (correct.length === 0) issue("Au moins une bonne réponse", "correctOptionIds");
      if (part.type === "single" && correct.length > 1) issue("Une seule bonne réponse pour un choix unique", "correctOptionIds");
      const ids = new Set(options.map((option) => option.id));
      if (correct.some((id) => !ids.has(id))) issue("Une bonne réponse ne correspond à aucune proposition", "correctOptionIds");
      if (ids.size !== options.length) issue("Deux propositions ont le même identifiant", "options");
    }
    if (part.type === "boolean" && part.correctBoolean === undefined) issue("Choisir oui ou non", "correctBoolean");
    if (part.type === "number" && part.correctNumber === undefined) issue("La bonne réponse est requise", "correctNumber");
    if (part.type === "text" && !part.correctText?.trim()) issue("La bonne réponse est requise", "correctText");
    if (part.type === "card" && !(part.correctCardIds ?? []).length) issue("Choisir la bonne carte", "correctCardIds");
  });

const translationPartSchema = z.object({
  prompt: z.string().max(1000).optional(),
  options: z.record(idSchema, z.string().max(300)).optional(),
  correctText: z.string().max(300).optional(),
});

export const dailyTranslationSchema = z.object({
  lang: z.enum(locales),
  status: z.enum(["ai", "reviewed"]),
  title: z.string().max(200),
  situation: z.string().max(6000),
  explanation: z.string().max(6000),
  parts: z.record(idSchema, translationPartSchema).default({}),
});

export const dailyQuestionInputSchema = z.object({
  gameId: z.string().regex(/^[0-9a-fA-F]{24}$/, "Jeu invalide"),
  status: z.enum(DAILY_QUESTION_STATUSES as [string, ...string[]]),
  title: z.string().trim().min(1, "Le titre est requis").max(200),
  situation: z.string().trim().min(1, "La situation est requise").max(6000),
  parts: z.array(dailyPartSchema).min(1, "Au moins une question").max(6),
  explanation: z.string().trim().min(1, "L'explication est requise").max(6000),
  ruleRefs: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]).default(2),
  expertOnly: z.boolean().default(false),
  originalLang: z.enum(locales),
  translations: z.array(dailyTranslationSchema).max(locales.length).default([]),
  scheduledFor: z
    .string()
    .refine((value) => value === "" || isDay(value), "Date invalide")
    .optional(),
  source: z
    .union([z.object({ kind: z.literal("manual") }), z.object({ kind: z.literal("ruling"), errataId: z.string().min(1).max(64) })])
    .default({ kind: "manual" }),
});

export type DailyQuestionInput = z.infer<typeof dailyQuestionInputSchema>;

export const dailyAnswerSchema = z.object({
  answers: z
    .record(idSchema, z.union([z.string().max(300), z.array(z.string().min(1).max(200)).max(20), z.number(), z.boolean()]))
    .refine((answers) => Object.keys(answers).length <= 10, "Trop de réponses"),
});

export const dailyContestSchema = z.object({
  reason: z.string().trim().min(10, "Expliquez en quelques mots ce qui vous semble faux").max(2000),
  proposed: z.string().trim().max(500).optional(),
});

export const subscriptionInputSchema = z.object({
  kind: z.literal("daily-rules-quiz"),
  gameId: z.string().regex(/^[0-9a-fA-F]{24}$/),
  channels: z.object({ push: z.boolean(), discord: z.boolean() }),
  hour: z.number().int().min(0).max(23),
  /** Langue des envois ; absente, la précédente est gardée (le français par défaut). */
  lang: z.enum(locales).optional(),
});
