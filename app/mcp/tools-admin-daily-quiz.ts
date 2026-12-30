import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { ObjectId } from "mongodb";
import { z } from "zod";

import { locales, type Locale } from "@/i18n/config";
import { convertRulingAs, questionToInput, retireDailyQuestionAs, retireSummary, saveDailyQuestionAs } from "@/lib/admin/daily-quiz";
import { translateQuestion } from "@/lib/daily-quiz/ai";
import { decodeCursor } from "@/lib/daily-quiz/cursor";
import { addDays, dayOf } from "@/lib/daily-quiz/days";
import { DAILY_QUESTION_STATUSES, type DailyPart, type DailyQuestion } from "@/lib/daily-quiz/types";
import { successRate } from "@/lib/daily-quiz/view";
import { getCardsByIds, getCardsByNames } from "@/lib/db/cards";
import {
  BANK_VIEWS,
  countBank,
  countReadyQueue,
  getQuestion,
  listBank,
  listContests,
  nextFreeDay,
  type BankView,
} from "@/lib/db/daily-quiz";
import { listRulingsToConvert } from "@/lib/db/daily-quiz-rulings";
import { UNTRUSTED_NOTE, untrusted } from "@/lib/mcp/admin";
import { linkLine, mcpLinks } from "@/lib/mcp/links";
import type { Game } from "@/lib/types/Game";
import { registerJoutesTool, type ToolResult } from "./tool-policy";
import { errorResult, textResult, withToolLogging } from "./tools";
import { adminIdFrom, resolveAdminGame } from "./admin-shared";

/*
 * Outils d'administration du quiz du jour : la banque de questions, comme
 * `/admin/quiz-du-jour` (logique partagée dans `lib/admin/daily-quiz.ts`).
 * Écrire des questions d'avance depuis Claude, convertir des rulings, traduire.
 */

const PAGE_SIZE = 20;

const VIEW_LABELS: Record<BankView, string> = {
  "a-relire": "à relire",
  brouillons: "brouillons",
  pretes: "prêtes (pas encore posées)",
  posees: "déjà posées",
  traductions: "traductions à relire",
  contestees: "contestées",
  retirees: "retirées",
};

const STATUS_LABELS: Record<DailyQuestion["status"], string> = {
  draft: "brouillon",
  review: "à relire",
  ready: "prête",
  retired: "retirée",
};

/* ------------------------------------------------------------------ */
/* Schémas                                                             */
/* ------------------------------------------------------------------ */

const gameRef = z.string().min(1).describe("Le jeu : nom, slug ou identifiant (list_games).");
const questionRef = z.string().min(1).describe("L'identifiant de la question (admin_list_daily_questions).");
const langEnum = z.enum(locales as unknown as [Locale, ...Locale[]]);

const partInput = z.object({
  id: z.string().regex(/^[A-Za-z0-9_-]+$/).max(64).optional().describe("Identifiant de la sous-question ; p1, p2… si absent."),
  type: z
    .enum(["single", "multiple", "boolean", "number", "text", "card"])
    .describe("single : un choix ; multiple : plusieurs choix ; boolean : oui/non ; number ; text (variantes acceptées séparées par « | ») ; card : désigner une carte."),
  prompt: z.string().min(1).max(1000).describe("L'énoncé de la sous-question (Markdown ; [Nom de carte] entre crochets devient un lien)."),
  options: z
    .array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]+$/).max(64).optional(), text: z.string().min(1).max(300), correct: z.boolean().optional() }))
    .max(12)
    .optional()
    .describe("single / multiple : les propositions ; `correct: true` sur la ou les bonnes."),
  correctBoolean: z.boolean().optional().describe("boolean : la bonne réponse."),
  correctNumber: z.number().optional().describe("number : la bonne réponse."),
  correctText: z.string().max(300).optional().describe("text : la bonne réponse, variantes séparées par « | » (comparées sans casse ni accents)."),
  cards: z
    .array(z.string().min(1).max(200))
    .max(30)
    .optional()
    .describe("card : la sélection proposée (noms exacts ou identifiants) ; absente = recherche dans tout le catalogue."),
  correctCards: z
    .array(z.string().min(1).max(200))
    .max(10)
    .optional()
    .describe("card : la ou les bonnes cartes (noms exacts ou identifiants) ; toutes leurs impressions sont acceptées."),
});

type PartInput = z.infer<typeof partInput>;

const questionFields = {
  title: z.string().min(1).max(200).describe("Titre court de la situation."),
  situation: z.string().min(1).max(6000).describe("La situation de jeu (Markdown, cartes entre [crochets])."),
  parts: z.array(partInput).min(1).max(6).describe("Les sous-questions ; « trouvée » si toutes sont justes."),
  explanation: z.string().min(1).max(6000).describe("L'explication montrée après la réponse."),
  ruleRefs: z.array(z.string().min(1).max(80)).max(10).describe("Les règles citées (« CR 359.2 »…)."),
  difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]).describe("1 facile, 2 moyen, 3 difficile."),
  expertOnly: z.boolean().describe("Question bonus réservée à Joutes Expert."),
  lang: langEnum.describe("Langue dans laquelle la question est écrite (sa VO)."),
  scheduledFor: z
    .string()
    .describe("Jour où la poser (AAAA-MM-JJ, heure de Paris), « next » pour le prochain jour libre, ou vide pour la file d'attente."),
  status: z.enum(DAILY_QUESTION_STATUSES as [DailyQuestion["status"], ...DailyQuestion["status"][]]).describe(
    "draft (brouillon), review (à relire), ready (prête : peut être posée), retired (retirée)."
  ),
};

/* ------------------------------------------------------------------ */
/* Aides                                                               */
/* ------------------------------------------------------------------ */

async function gameOf(ref: string): Promise<{ game: Game } | { error: ToolResult }> {
  const resolved = await resolveAdminGame(ref);
  if ("error" in resolved) return resolved;
  if (!resolved.game.features?.quizz) {
    return { error: errorResult(`Le jeu ${resolved.game.name} n'a pas la fonctionnalité « Quizz » : le quiz du jour y est fermé (admin_update_game).`) };
  }
  return resolved;
}

function slugOf(game: Pick<Game, "id" | "slug">): string {
  return game.slug ?? game.id;
}

/** Les cartes désignées par nom ou identifiant ; rend les références introuvables. */
async function resolveCards(gameId: string, refs: string[]): Promise<{ ids: string[]; missing: string[] }> {
  if (!refs.length || !ObjectId.isValid(gameId)) return { ids: [], missing: refs };
  const oid = new ObjectId(gameId);
  const byId = await getCardsByIds(oid, refs);
  const foundIds = new Set(byId.map((card) => card.id));
  const rest = refs.filter((ref) => !foundIds.has(ref));
  const byName = rest.length ? await getCardsByNames(oid, rest) : [];
  const ids = [...byId.map((card) => card.id)];
  const missing: string[] = [];
  for (const ref of rest) {
    const matches = byName.filter((card) => card.name.toLowerCase() === ref.toLowerCase());
    if (!matches.length) missing.push(ref);
    // Une seule impression suffit : l'enregistrement ajoute les autres du même nom.
    else ids.push(matches[0].id);
  }
  return { ids: [...new Set(ids)], missing };
}

async function toParts(gameId: string, inputs: PartInput[]): Promise<{ parts: DailyPart[] } | { error: ToolResult }> {
  const parts: DailyPart[] = [];
  for (const [index, input] of inputs.entries()) {
    const id = input.id ?? `p${index + 1}`;
    const part: DailyPart = { id, type: input.type, prompt: input.prompt };
    if (input.type === "single" || input.type === "multiple") {
      const options = (input.options ?? []).map((option, i) => ({ id: option.id ?? String.fromCharCode(97 + i), text: option.text, correct: !!option.correct }));
      part.options = options.map(({ id: optionId, text }) => ({ id: optionId, text }));
      part.correctOptionIds = options.filter((option) => option.correct).map((option) => option.id);
    }
    if (input.type === "boolean") part.correctBoolean = input.correctBoolean;
    if (input.type === "number") part.correctNumber = input.correctNumber;
    if (input.type === "text") part.correctText = input.correctText;
    if (input.type === "card") {
      const [selection, correct] = await Promise.all([resolveCards(gameId, input.cards ?? []), resolveCards(gameId, input.correctCards ?? [])]);
      const missing = [...selection.missing, ...correct.missing];
      if (missing.length) return { error: errorResult(`Sous-question ${id} : carte(s) introuvable(s) dans ce jeu : ${missing.join(", ")}.`) };
      part.cardIds = selection.ids;
      part.correctCardIds = correct.ids;
      if (part.cardIds.length && part.correctCardIds.some((cardId) => !part.cardIds!.includes(cardId))) {
        part.cardIds = [...new Set([...part.cardIds, ...part.correctCardIds])];
      }
    }
    parts.push(part);
  }
  return { parts };
}

async function scheduleFor(gameId: string, value: string | undefined): Promise<string | undefined | ToolResult> {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed === "next") return nextFreeDay(gameId, addDays(dayOf(), 1), (day) => addDays(day, 1));
  if (trimmed && trimmed <= dayOf()) return errorResult(`Le ${trimmed} n'est pas dans le futur : donnez un jour à partir de demain, « next », ou vide.`);
  return trimmed;
}

function describePart(part: DailyPart, index: number, cardNames: Map<string, string>): string {
  const head = `  ${index + 1}. [${part.type}] ${part.prompt}`;
  switch (part.type) {
    case "single":
    case "multiple":
      return [head, ...(part.options ?? []).map((option) => `     ${part.correctOptionIds?.includes(option.id) ? "✓" : "·"} ${option.id}) ${option.text}`)].join("\n");
    case "boolean":
      return `${head}\n     Réponse : ${part.correctBoolean ? "oui" : "non"}`;
    case "number":
      return `${head}\n     Réponse : ${part.correctNumber}`;
    case "text":
      return `${head}\n     Réponse : ${part.correctText}`;
    case "card": {
      const names = (ids: string[] = []) => [...new Set(ids.map((id) => cardNames.get(id) ?? id))].join(", ");
      return `${head}\n     ${part.cardIds?.length ? `Sélection : ${names(part.cardIds)}` : "Tout le catalogue"}\n     Réponse : ${names(part.correctCardIds)}`;
    }
  }
}

async function cardNamesOf(question: DailyQuestion): Promise<Map<string, string>> {
  const ids = question.parts.flatMap((part) => [...(part.cardIds ?? []), ...(part.correctCardIds ?? [])]);
  if (!ids.length || !ObjectId.isValid(question.gameId)) return new Map();
  const cards = await getCardsByIds(new ObjectId(question.gameId), [...new Set(ids)].slice(0, 300));
  return new Map(cards.map((card) => [card.id, card.name]));
}

function questionLine(question: DailyQuestion): string {
  const bits = [
    STATUS_LABELS[question.status],
    `difficulté ${question.difficulty}`,
    question.expertOnly ? "Joutes Expert" : null,
    question.usedOn ? `posée le ${question.usedOn}` : question.scheduledFor ? `prévue le ${question.scheduledFor}` : null,
    question.usedOn ? `${successRate(question.stats) ?? "—"} % de réussite sur ${question.stats.answered}` : null,
    question.contests.open ? `${question.contests.open} contestation(s) ouverte(s)` : null,
    question.translations.length ? `traductions : ${question.translations.map((t) => `${t.lang}${t.status === "ai" ? " (IA)" : ""}`).join(", ")}` : null,
  ].filter(Boolean);
  return `- **${question.title}** (id ${question.id}) — ${bits.join(" · ")}`;
}

/* ------------------------------------------------------------------ */
/* Outils                                                              */
/* ------------------------------------------------------------------ */

async function handleList(args: { game: string; view?: BankView | "rulings"; search?: string; after?: string }): Promise<ToolResult> {
  const resolved = await gameOf(args.game);
  if ("error" in resolved) return resolved.error;
  const { game } = resolved;
  const view = args.view ?? "a-relire";
  const page = { limit: PAGE_SIZE, after: decodeCursor(args.after ?? null) };
  const [counts, readyFree, readyExpert] = await Promise.all([countBank(game.id), countReadyQueue(game.id, false), countReadyQueue(game.id, true)]);
  const summary =
    `**Quiz du jour — ${game.name}**\n` +
    `Réserve : ${readyFree} question(s) prête(s) (${readyFree} jour(s) d'avance)${readyFree < 7 ? " ⚠ moins d'une semaine" : ""}, ${readyExpert} bonus Expert.\n` +
    BANK_VIEWS.map((entry) => `${VIEW_LABELS[entry]} : ${counts[entry]}`).join(" · ") +
    `\n\n`;

  if (view === "rulings") {
    const rulings = await listRulingsToConvert(game.id, { search: args.search }, page);
    const body = rulings.items.length
      ? rulings.items
          .map((ruling) => `- ${ruling.id} (${ruling.originalLang}, ${ruling.cardNames.join(", ") || "sans carte"}) : ${untrusted(ruling.details.slice(0, 280))}`)
          .join("\n")
      : "Aucun ruling à convertir.";
    return textResult(
      summary +
        `**Rulings pas encore convertis** (${rulings.total}) :\n${body}\n\n` +
        (rulings.next ? `Suite : after « ${rulings.next} ». ` : "") +
        "Convertir : admin_convert_ruling.\n" +
        UNTRUSTED_NOTE +
        linkLine(mcpLinks.adminDailyQuiz(slugOf(game), "rulings"))
    );
  }

  const bank = await listBank({ view, gameId: game.id, search: args.search }, page);
  const body = bank.items.length ? bank.items.map(questionLine).join("\n") : "Aucune question dans cette vue.";
  return textResult(
    summary +
      `**${VIEW_LABELS[view]}** (${bank.total}) :\n${body}\n\n` +
      (bank.next ? `Suite : after « ${bank.next} ». ` : "") +
      "Détail : admin_get_daily_question." +
      linkLine(mcpLinks.adminDailyQuiz(slugOf(game), view))
  );
}

async function handleGet(args: { id: string }): Promise<ToolResult> {
  const question = await getQuestion(args.id);
  if (!question) return errorResult(`Question « ${args.id} » introuvable.`);
  const [names, contests] = await Promise.all([cardNamesOf(question), listContests(question.id, "open", { limit: 10 })]);
  const translations = question.translations.length
    ? question.translations.map((t) => `- ${t.lang} (${t.status === "ai" ? "IA, à relire" : "relue"}) : ${t.title}`).join("\n")
    : "Aucune.";
  const contestLines = contests.items.length
    ? contests.items.map((contest) => `- ${untrusted(contest.reason)}${contest.proposed ? ` → proposé : ${untrusted(contest.proposed)}` : ""}`).join("\n") +
      `\n${UNTRUSTED_NOTE}`
    : "Aucune ouverte.";
  return textResult(
    `${questionLine(question)}\nVO : ${question.originalLang} · source : ${question.source.kind === "ruling" ? `ruling ${question.source.errataId}` : "écrite à la main"}\n\n` +
      `**Situation**\n${question.situation}\n\n**Sous-questions**\n${question.parts.map((part, i) => describePart(part, i, names)).join("\n")}\n\n` +
      `**Explication**\n${question.explanation}\n${question.ruleRefs.length ? `Règles : ${question.ruleRefs.join(", ")}\n` : ""}\n` +
      `**Traductions**\n${translations}\n\n**Contestations ouvertes** (${question.contests.open})\n${contestLines}` +
      linkLine(mcpLinks.adminDailyQuestion(question.id))
  );
}

async function handleCreate(args: {
  game: string;
  title: string;
  situation: string;
  parts: PartInput[];
  explanation: string;
  ruleRefs?: string[];
  difficulty?: 1 | 2 | 3;
  expertOnly?: boolean;
  lang: Locale;
  scheduledFor?: string;
  status?: DailyQuestion["status"];
}, ctx: ServerContext): Promise<ToolResult> {
  const resolved = await gameOf(args.game);
  if ("error" in resolved) return resolved.error;
  const { game } = resolved;
  const parts = await toParts(game.id, args.parts);
  if ("error" in parts) return parts.error;
  const scheduled = await scheduleFor(game.id, args.scheduledFor);
  if (scheduled && typeof scheduled === "object") return scheduled;
  const result = await saveDailyQuestionAs(
    null,
    {
      gameId: game.id,
      status: args.status ?? "review",
      title: args.title,
      situation: args.situation,
      parts: parts.parts,
      explanation: args.explanation,
      ruleRefs: args.ruleRefs ?? [],
      difficulty: args.difficulty ?? 2,
      expertOnly: args.expertOnly ?? false,
      originalLang: args.lang,
      translations: [],
      scheduledFor: (scheduled as string | undefined) ?? "",
      source: { kind: "manual" },
    },
    adminIdFrom(ctx)
  );
  if (!result.success) return errorResult(`Question refusée — ${result.error}`);
  const question = result.value;
  return textResult(
    `Question créée (${STATUS_LABELS[question.status]}${question.scheduledFor ? `, prévue le ${question.scheduledFor}` : ""}) : ${question.title} — id ${question.id}.\n` +
      (question.status === "ready" ? "" : "Elle ne sera posée qu'une fois passée « prête » (admin_update_daily_question, status ready).\n") +
      "Traductions : admin_translate_daily_question." +
      linkLine(mcpLinks.adminDailyQuestion(question.id))
  );
}

async function handleUpdate(args: {
  id: string;
  title?: string;
  situation?: string;
  parts?: PartInput[];
  explanation?: string;
  ruleRefs?: string[];
  difficulty?: 1 | 2 | 3;
  expertOnly?: boolean;
  scheduledFor?: string;
  status?: DailyQuestion["status"];
}, ctx: ServerContext): Promise<ToolResult> {
  const question = await getQuestion(args.id);
  if (!question) return errorResult(`Question « ${args.id} » introuvable.`);
  if (question.usedOn && args.parts) {
    return errorResult("Question déjà posée : ses sous-questions ne changent plus ici. Pour corriger une réponse contestée, passez par l'écran de la question (décision « Corriger »).");
  }
  if (question.usedOn && args.expertOnly !== undefined && args.expertOnly !== question.expertOnly) {
    return errorResult("Question déjà posée : elle reste " + (question.expertOnly ? "réservée à Joutes Expert" : "gratuite") + ", pour ne pas retirer leur réponse à ceux qui y ont joué.");
  }
  const input = questionToInput(question);
  let parts = input.parts;
  if (args.parts) {
    const built = await toParts(question.gameId, args.parts);
    if ("error" in built) return built.error;
    parts = built.parts as typeof parts;
  }
  const scheduled = question.usedOn ? undefined : await scheduleFor(question.gameId, args.scheduledFor);
  if (scheduled && typeof scheduled === "object") return scheduled;
  const result = await saveDailyQuestionAs(
    question.id,
    {
      ...input,
      parts,
      ...(args.title !== undefined ? { title: args.title } : {}),
      ...(args.situation !== undefined ? { situation: args.situation } : {}),
      ...(args.explanation !== undefined ? { explanation: args.explanation } : {}),
      ...(args.ruleRefs !== undefined ? { ruleRefs: args.ruleRefs } : {}),
      ...(args.difficulty !== undefined ? { difficulty: args.difficulty } : {}),
      ...(args.expertOnly !== undefined ? { expertOnly: args.expertOnly } : {}),
      ...(scheduled !== undefined ? { scheduledFor: scheduled } : {}),
      // Le retrait passe après, par `retireDailyQuestionAs` : la question du jour se remplace.
      ...(args.status !== undefined && args.status !== "retired" ? { status: args.status } : {}),
    },
    adminIdFrom(ctx)
  );
  if (!result.success) return errorResult(`Modification refusée — ${result.error}`);
  if (args.status === "retired") {
    const retired = await retireDailyQuestionAs(question.id, adminIdFrom(ctx));
    if (!retired.success) return errorResult(`Retrait refusé — ${retired.error}`);
    return textResult(`${retireSummary(retired.value)}.` + linkLine(mcpLinks.adminDailyQuestion(question.id)));
  }
  return textResult(`Question modifiée : ${questionLine(result.value).slice(2)}` + linkLine(mcpLinks.adminDailyQuestion(result.value.id)));
}

async function handleConvert(args: { game: string; ruling: string }, ctx: ServerContext): Promise<ToolResult> {
  const resolved = await gameOf(args.game);
  if ("error" in resolved) return resolved.error;
  const result = await convertRulingAs(resolved.game.id, args.ruling.trim(), adminIdFrom(ctx));
  if (!result.success) return errorResult(result.error);
  const question = result.value;
  return textResult(
    `Ruling converti en question « à relire » : ${question.title} — id ${question.id}, avec ses traductions par IA (${question.translations.map((t) => t.lang).join(", ") || "aucune"}).\n` +
      "Relisez-la (admin_get_daily_question), puis passez-la « prête » (admin_update_daily_question, status ready)." +
      linkLine(mcpLinks.adminDailyQuestion(question.id))
  );
}

async function handleTranslate(args: { id: string; lang: Locale }, ctx: ServerContext): Promise<ToolResult> {
  const question = await getQuestion(args.id);
  if (!question) return errorResult(`Question « ${args.id} » introuvable.`);
  if (args.lang === question.originalLang) return errorResult(`La question est écrite en ${args.lang} : c'est sa VO.`);
  const translation = await translateQuestion(question, args.lang);
  const input = questionToInput(question);
  const { updatedAt: _ignored, ...entry } = translation;
  const result = await saveDailyQuestionAs(
    question.id,
    { ...input, translations: [...input.translations.filter((t) => t.lang !== args.lang), entry] },
    adminIdFrom(ctx)
  );
  if (!result.success) return errorResult(`Traduction refusée — ${result.error}`);
  return textResult(
    `Traduction ${args.lang} générée par l'IA et enregistrée (à relire) : ${translation.title}.\nLa marquer relue se fait dans l'écran de la question.` +
      linkLine(mcpLinks.adminDailyQuestion(question.id))
  );
}

export function registerAdminDailyQuizTools(server: McpServer) {
  registerJoutesTool(server, "admin_list_daily_questions", {
    title: "Lister la banque du quiz du jour",
    description:
      "La banque de questions du quiz du jour d'un jeu : réserve restante (jours d'avance), compteurs par vue, et une page de questions (à relire, brouillons, prêtes, posées, traductions, contestées, retirées) ou des rulings pas encore convertis (view « rulings »).",
    inputSchema: {
      game: gameRef,
      view: z.enum(["a-relire", "brouillons", "pretes", "posees", "traductions", "contestees", "retirees", "rulings"]).optional().describe("La vue ; « a-relire » par défaut."),
      search: z.string().max(100).optional().describe("Filtre sur le titre ou la situation (ou le texte du ruling)."),
      after: z.string().max(200).optional().describe("Curseur de la page suivante, rendu par l'appel précédent."),
    },
  }, withToolLogging("admin_list_daily_questions", handleList));

  registerJoutesTool(server, "admin_get_daily_question", {
    title: "Lire une question du quiz du jour",
    description: "Une question en entier : situation, sous-questions et bonnes réponses, explication, traductions, statistiques et contestations ouvertes.",
    inputSchema: { id: questionRef },
  }, withToolLogging("admin_get_daily_question", handleGet));

  registerJoutesTool(server, "admin_create_daily_question", {
    title: "Écrire une question du quiz du jour",
    description:
      "Ajouter une question de règles à la banque d'un jeu, comme depuis « Écrire une question ». Rangée « à relire » par défaut ; seule une question « prête » peut être posée. Sans date, elle prend place dans la file (la plus ancienne prête passe d'abord). Une question n'est posée qu'une fois.",
    inputSchema: {
      game: gameRef,
      ...questionFields,
      ruleRefs: questionFields.ruleRefs.optional(),
      difficulty: questionFields.difficulty.optional(),
      expertOnly: questionFields.expertOnly.optional(),
      scheduledFor: questionFields.scheduledFor.optional(),
      status: questionFields.status.optional(),
    },
  }, withToolLogging("admin_create_daily_question", handleCreate));

  registerJoutesTool(server, "admin_update_daily_question", {
    title: "Modifier une question du quiz du jour",
    description:
      "Modifier une question : seuls les champs donnés changent. Passer status à « ready » la rend posable, « retired » la retire ; si c'est la question posée aujourd'hui, les réponses des joueurs sont annulées et une autre question prend sa place. Les sous-questions d'une question déjà posée ne se modifient pas ici.",
    inputSchema: {
      id: questionRef,
      title: questionFields.title.optional(),
      situation: questionFields.situation.optional(),
      parts: questionFields.parts.optional(),
      explanation: questionFields.explanation.optional(),
      ruleRefs: questionFields.ruleRefs.optional(),
      difficulty: questionFields.difficulty.optional(),
      expertOnly: questionFields.expertOnly.optional(),
      scheduledFor: questionFields.scheduledFor.optional(),
      status: questionFields.status.optional(),
    },
  }, withToolLogging("admin_update_daily_question", handleUpdate));

  registerJoutesTool(server, "admin_convert_ruling", {
    title: "Convertir un ruling en question",
    description:
      "Faire écrire par l'IA une question du quiz du jour à partir d'un ruling du site (admin_list_daily_questions, view « rulings »), avec ses traductions. Elle est rangée « à relire ».",
    inputSchema: { game: gameRef, ruling: z.string().min(1).describe("L'identifiant du ruling.") },
  }, withToolLogging("admin_convert_ruling", handleConvert));

  registerJoutesTool(server, "admin_translate_daily_question", {
    title: "Traduire une question par l'IA",
    description: "Générer par l'IA la traduction d'une question dans une langue du site et l'enregistrer, marquée « IA, à relire ». Remplace une traduction existante dans cette langue.",
    inputSchema: { id: questionRef, lang: langEnum.describe("La langue cible.") },
  }, withToolLogging("admin_translate_daily_question", handleTranslate));
}
