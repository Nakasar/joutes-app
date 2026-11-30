import "server-only";

import { ObjectId } from "mongodb";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getGameById } from "@/lib/db/games.ts";
import { getGameCardsForIndexing } from "@/lib/db/cards.ts";
import { saveCardGlossaryField, saveCardTranslation } from "@/lib/db/card-translations.ts";
import { gameIdSchema } from "@/lib/schemas/game.schema.ts";
import { isCardLanguage } from "@/lib/constants/card-languages.ts";
import { toSearchDocument } from "@/lib/cards/search-document.ts";
import meilisearch, { cardIndexFor } from "@/lib/meilisearch.ts";

/*
 * Traduire les cartes d'un jeu, sans la porte.
 *
 * Partagé par les actions de `/admin/translations` et par les outils MCP
 * d'administration. Qui appelle ces fonctions a déjà vérifié que `actorId`
 * est administrateur.
 */

export type TranslationActionResult = {
  success: boolean;
  error?: string;
  /** Enregistré, mais la recherche n'est pas à jour. */
  warning?: string;
  /** Les autres cartes du même nom qui ont reçu la traduction. */
  shared?: number;
};

const languageSchema = z.string().refine(isCardLanguage, "Langue inconnue");
const cardIdSchema = z.string().trim().min(1).max(200);

const translationSchema = z.object({
  name: z.string().max(200, "Le nom est trop long").optional(),
  text: z.string().max(5000, "Le texte est trop long").optional(),
  status: z.enum(["draft", "done"]),
});

const glossarySchema = z.object({
  field: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, "Catégorie invalide"),
  entries: z
    .array(
      z.object({
        en: z.string().min(1).max(200),
        value: z.string().max(200),
        reminder: z.string().max(1000).optional(),
      })
    )
    .max(1000),
});

/**
 * Enregistre la traduction d'une carte et la repousse dans l'index de
 * recherche, qui porte les noms traduits (recherche, scanner).
 */
export async function saveTranslationAs(
  actorId: string,
  gameId: string,
  lang: string,
  cardId: string,
  input: { name?: string; text?: string; status: "draft" | "done" }
): Promise<TranslationActionResult> {
  try {
    const validatedGameId = gameIdSchema.parse(gameId);
    const validatedLang = languageSchema.parse(lang);
    const data = translationSchema.parse(input);
    cardId = cardIdSchema.parse(cardId);

    const game = await getGameById(validatedGameId);
    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    const saved = await saveCardTranslation(new ObjectId(validatedGameId), cardId, validatedLang, data, actorId);
    if (saved === null) {
      return { success: false, error: `La carte « ${cardId} » n'existe pas pour ce jeu.` };
    }

    let warning: string | undefined;
    const indexConfig = cardIndexFor(game.slug);
    if (indexConfig) {
      try {
        const cards = await getGameCardsForIndexing(new ObjectId(validatedGameId), saved);
        if (cards.length > 0) {
          await meilisearch.index(indexConfig.name).addDocuments(cards.map((card) => toSearchDocument(indexConfig, card)));
        }
      } catch (error) {
        console.error("Erreur lors de l'indexation de la traduction:", error);
        warning = "La traduction est enregistrée, mais la recherche ne la connaît pas encore.";
      }
    }

    revalidatePath("/admin/translations");
    for (const id of saved) {
      revalidatePath(`/games/${game.slug ?? game.id}/cards/${id}`);
    }

    return { success: true, warning, shared: saved.length - 1 };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de l'enregistrement de la traduction:", error);
    return { success: false, error: "La traduction n'a pas pu être enregistrée." };
  }
}

export async function saveGlossaryAs(
  actorId: string,
  gameId: string,
  lang: string,
  field: string,
  entries: { en: string; value: string; reminder?: string }[]
): Promise<TranslationActionResult> {
  try {
    const validatedGameId = gameIdSchema.parse(gameId);
    const validatedLang = languageSchema.parse(lang);
    const data = glossarySchema.parse({ field, entries });

    const game = await getGameById(validatedGameId);
    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    await saveCardGlossaryField(new ObjectId(validatedGameId), validatedLang, data.field, data.entries, actorId);

    // Le glossaire se lit à l'affichage : il n'y a rien à réindexer, seulement
    // les écrans qui le montrent à rafraîchir.
    revalidatePath("/admin/translations");
    revalidatePath(`/games/${game.slug ?? game.id}/cards`, "layout");

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de l'enregistrement du glossaire:", error);
    return { success: false, error: "Le glossaire n'a pas pu être enregistré." };
  }
}
