import "server-only";

/*
 * Écrire au catalogue de cartes d'un jeu, sans la porte.
 *
 * Partagé par les actions de `/admin/cards` et par les outils MCP
 * d'administration. Qui appelle ces fonctions a déjà vérifié que `actorId`
 * est administrateur.
 */

import { ObjectId } from "mongodb";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  addPrintingToCards,
  cardIdExists,
  createCard,
  getGameCard,
  getGameCardFilterFacets,
  getGameCardsForIndexing,
  iterateGameCardsForIndexing,
  patchCard,
  updateCard,
  type BulkPrintingOutcome,
  type CardAttributeValue,
} from "@/lib/db/cards.ts";
import { parseCardIdList } from "@/lib/cards/bulk-printings.ts";
// Même correspondance d'identifiant que les scripts d'import : les deux
// chemins écrivent dans le même index.
import { searchDocumentId } from "@/lib/cards/import-search.ts";
import { type CardTranslations } from "@/lib/cards/translations.ts";
import { toSearchDocument } from "@/lib/cards/search-document.ts";
import { getGameById } from "@/lib/db/games.ts";
import { cardPrintingFieldsSchema, cardSchema, refinePrintingIdentity } from "@/lib/schemas/card.schema.ts";
import { gameIdSchema } from "@/lib/schemas/game.schema.ts";
import { withUniquePrintingIds } from "@/lib/constants/card-ids.ts";
import meilisearch, {
  cardIndexFor,
  cardIndexSettings,
  ensureCardIndex,
} from "@/lib/meilisearch.ts";

export type SaveCardResult = {
  success: boolean;
  error?: string;
  /** La carte est en base mais la recherche n'est pas à jour. */
  warning?: string;
  cardId?: string;
};

export type CardPayload = {
  id: string;
  name: string;
  setCode: string;
  collectorNumber: string;
  lang: string;
  image?: string;
  text?: string;
  foil?: boolean;
  printings?: { id?: string; name: string; foil?: boolean; image?: string; setCode?: string; collectorNumber?: string }[];
  attributes?: Record<string, CardAttributeValue>;
};

/**
 * Champs communs écrits en base à partir du formulaire. `foil` et `printings`
 * ne sont écrits que s'ils portent une information : sinon ils valent
 * `undefined`, ce qui les retire du document à la modification.
 */
function toCoreCardFields(card: z.infer<typeof cardSchema>) {
  const printings = withUniquePrintingIds(card.printings ?? []).map((printing) => ({
    id: printing.id,
    name: printing.name,
    ...(printing.foil ? { foil: true } : {}),
    ...(printing.image ? { image: printing.image } : {}),
    ...(printing.setCode ? { setCode: printing.setCode } : {}),
    ...(printing.collectorNumber ? { collectorNumber: printing.collectorNumber } : {}),
  }));

  return {
    id: card.id,
    name: card.name,
    setCode: card.setCode,
    collectorNumber: card.collectorNumber,
    lang: card.lang,
    image: card.image || undefined,
    text: card.text || undefined,
    foil: card.foil ? true : undefined,
    printings: printings.length > 0 ? printings : undefined,
  };
}

/**
 * Indexe la carte pour la recherche. La base fait foi : un échec n'annule pas
 * l'écriture, il est seulement signalé. `previousCardId` permet de retirer
 * l'ancien document quand l'identifiant a changé.
 */
async function indexCard(
  gameSlug: string | undefined,
  card: z.infer<typeof cardSchema>,
  previousCardId?: string,
  /** Le formulaire ne les porte pas : relues en base, pour ne pas les retirer de l'index. */
  translations?: CardTranslations
): Promise<string | undefined> {
  const indexConfig = cardIndexFor(gameSlug);
  if (!indexConfig) {
    return "La carte a été enregistrée ; ce jeu n'a pas d'index de recherche, elle n'apparaîtra pas dans la recherche de cartes.";
  }

  try {
    // La toute première carte d'un jeu crée son index : il lui faut sa clé
    // primaire, que Meilisearch ne sait pas déduire d'un document portant à la
    // fois `id` et `cardId`.
    await ensureCardIndex(indexConfig.name);

    const index = meilisearch.index(indexConfig.name);
    if (previousCardId && previousCardId !== card.id) {
      await index.deleteDocument(searchDocumentId(previousCardId));
    }
    await index.addDocuments([toSearchDocument(indexConfig, { ...card, translations })]);
    return undefined;
  } catch (error) {
    console.error("Erreur lors de l'indexation de la carte:", error);
    return "La carte a été enregistrée mais n'a pas pu être indexée : la recherche n'est pas à jour.";
  }
}

function revalidateCard(gameSlugOrId: string, ...cardIds: string[]) {
  revalidatePath("/admin/cards");
  revalidatePath(`/games/${gameSlugOrId}/cards`);
  for (const cardId of new Set(cardIds)) {
    revalidatePath(`/games/${gameSlugOrId}/cards/${cardId}`);
  }
}

/**
 * Revalidation d'une modification en masse : les listes, et rien d'autre.
 *
 * La fiche d'une carte lit la session (`headers()`) : elle est rendue à chaque
 * requête et n'a donc aucune entrée en cache à invalider. Une `revalidatePath`
 * par carte n'y changerait rien — et à mille cartes, ce serait mille appels
 * dans une action déjà bornée pour rester courte.
 */
function revalidateCardLists(gameSlugOrId: string) {
  revalidatePath("/admin/cards");
  revalidatePath(`/games/${gameSlugOrId}/cards`);
}

export type ReindexResult = {
  success: boolean;
  error?: string;
  /** Nombre de cartes envoyées à l'index. */
  sent?: number;
};

/** Cartes envoyées par requête à Meilisearch : assez pour limiter les aller-retours, assez peu pour garder des requêtes de taille raisonnable. */
const REINDEX_BATCH_SIZE = 500;

/**
 * Repousse toutes les cartes du jeu dans l'index de recherche. Utile après une
 * modification en masse en base, ou quand l'index a divergé.
 *
 * Les lots sont mis en file sans attendre que Meilisearch les ait traités :
 * l'indexation d'un gros catalogue dépasserait la durée d'une action serveur.
 * L'écriture est un upsert par identifiant — l'index n'est jamais vidé, donc
 * la recherche reste servie pendant l'opération.
 *
 * Les attributs filtrables et triables sont réglés au passage, d'après ceux que
 * portent réellement les cartes du jeu : sans eux, Meilisearch refuse les
 * filtres et les tris de l'exploration des cartes. C'est donc ici qu'on rattrape
 * un jeu dont le catalogue a gagné un nouvel attribut.
 */
export async function reindexGameCardsAs(gameId: string): Promise<ReindexResult> {
  try {
    const validatedGameId = gameIdSchema.parse(gameId);
    const game = await getGameById(validatedGameId);
    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    const indexConfig = cardIndexFor(game.slug);
    if (!indexConfig) {
      return { success: false, error: "Ce jeu n'a pas d'index de recherche : il n'y a rien à mettre à jour." };
    }

    // Un jeu dont l'index n'a jamais reçu de document n'en a pas encore : il
    // est créé ici, avec sa clé primaire, faute de quoi Meilisearch refuserait
    // le premier envoi sans savoir laquelle des deux clés en `id` choisir.
    await ensureCardIndex(indexConfig.name);

    const index = meilisearch.index(indexConfig.name);

    const facets = await getGameCardFilterFacets(new ObjectId(validatedGameId));
    await index.updateSettings(
      cardIndexSettings(indexConfig, {
        facetKeys: facets.map((facet) => facet.key),
        numericKeys: facets.flatMap((facet) => (facet.type === "number" ? [facet.key] : [])),
      })
    );

    let sent = 0;
    for await (const batch of iterateGameCardsForIndexing(new ObjectId(validatedGameId), REINDEX_BATCH_SIZE)) {
      await index.addDocuments(batch.map((card) => toSearchDocument(indexConfig, card)));
      sent += batch.length;
    }

    return { success: true, sent };
  } catch (error) {
    console.error("Erreur lors de la réindexation des cartes:", error);
    return { success: false, error: "La mise à jour de l'index a échoué." };
  }
}

export async function createGameCardAs(actorId: string, gameId: string, data: CardPayload): Promise<SaveCardResult> {
  try {
    const validatedGameId = gameIdSchema.parse(gameId);
    const card = cardSchema.parse(data);

    const game = await getGameById(validatedGameId);
    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    // Vérification demandée : deux cartes d'un même jeu ne peuvent pas porter le
    // même identifiant (SFD + 125 -> SFD125), sous peine de rendre ambigus les
    // liens de carte, la collection et les boosters qui s'y réfèrent.
    if (await cardIdExists(new ObjectId(validatedGameId), card.id)) {
      return { success: false, error: `La carte « ${card.id} » existe déjà pour ce jeu.` };
    }

    await createCard(
      new ObjectId(validatedGameId),
      { ...toCoreCardFields(card), attributes: card.attributes },
      actorId
    );

    const warning = await indexCard(game.slug, card);
    revalidateCard(game.slug ?? game.id, card.id);

    return { success: true, warning, cardId: card.id };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de la création de la carte:", error);
    return { success: false, error: "Erreur lors de la création de la carte" };
  }
}

export async function updateGameCardAs(
  actorId: string,
  gameId: string,
  currentCardId: string,
  data: CardPayload
): Promise<SaveCardResult> {
  try {
    const validatedGameId = gameIdSchema.parse(gameId);
    const card = cardSchema.parse(data);

    const game = await getGameById(validatedGameId);
    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    const existing = await getGameCard(new ObjectId(validatedGameId), currentCardId);
    if (!existing) {
      return { success: false, error: `La carte « ${currentCardId} » n'existe pas pour ce jeu.` };
    }

    // Même vérification qu'à la création dès que l'identifiant change.
    if (card.id !== currentCardId && (await cardIdExists(new ObjectId(validatedGameId), card.id))) {
      return { success: false, error: `La carte « ${card.id} » existe déjà pour ce jeu.` };
    }

    // Un attribut vidé dans le formulaire doit disparaître du document, pas
    // seulement être ignoré.
    const submittedKeys = new Set(Object.keys(card.attributes ?? {}));
    const removedAttributes = Object.keys(existing.attributes).filter((key) => !submittedKeys.has(key));

    await updateCard(
      new ObjectId(validatedGameId),
      currentCardId,
      { ...toCoreCardFields(card), attributes: card.attributes },
      { removedAttributes, editedBy: actorId }
    );

    const warning = await indexCard(game.slug, card, currentCardId, existing.translations);
    revalidateCard(game.slug ?? game.id, card.id, currentCardId);

    return { success: true, warning, cardId: card.id };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de la modification de la carte:", error);
    return { success: false, error: "Erreur lors de la modification de la carte" };
  }
}

/**
 * Retouche d'une carte publiée par une contribution : nom, texte et attributs
 * existants seulement. Réindexe la carte et rafraîchit sa fiche.
 */
export async function patchGameCardAs(
  actorId: string,
  gameId: string,
  cardId: string,
  patch: { name?: string; text?: string | null; attributes?: Record<string, CardAttributeValue | null> },
  /** Annulation d'une contribution : les champs remis sont rendus à l'import. */
  options: { revert?: boolean } = {}
): Promise<SaveCardResult> {
  try {
    const validatedGameId = gameIdSchema.parse(gameId);
    const game = await getGameById(validatedGameId);
    if (!game) return { success: false, error: "Jeu non trouvé" };
    if (patch.name !== undefined && !patch.name.trim()) return { success: false, error: "Le nom de la carte est requis" };
    if (typeof patch.text === "string" && patch.text.length > 5000) return { success: false, error: "Le texte de la carte est trop long" };

    const gameObjId = new ObjectId(validatedGameId);
    if (!(await patchCard(gameObjId, cardId, patch, actorId, options))) {
      return { success: false, error: `La carte « ${cardId} » n'existe pas pour ce jeu.` };
    }

    let warning: string | undefined;
    const indexConfig = cardIndexFor(game.slug);
    if (indexConfig) {
      try {
        const cards = await getGameCardsForIndexing(gameObjId, [cardId]);
        if (cards.length > 0) {
          await meilisearch.index(indexConfig.name).addDocuments(cards.map((card) => toSearchDocument(indexConfig, card)));
        }
      } catch (error) {
        console.error("Erreur lors de l'indexation de la carte:", error);
        warning = "La carte a été enregistrée mais n'a pas pu être indexée : la recherche n'est pas à jour.";
      }
    }
    revalidateCard(game.slug ?? game.id, cardId);
    return { success: true, warning, cardId };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de la retouche de la carte:", error);
    return { success: false, error: "Erreur lors de la modification de la carte" };
  }
}

export type BulkPrintingResult = {
  success: boolean;
  error?: string;
  outcome?: BulkPrintingOutcome;
  /** Les cartes sont écrites mais la recherche n'est pas à jour. */
  warning?: string;
};

/** Plafond d'identifiants par envoi : au-delà, l'action serveur deviendrait trop longue. */
const MAX_BULK_CARD_IDS = 1000;

const bulkPrintingSchema = z.object({
  cardIds: z.string().max(50_000, "La liste d'identifiants est trop longue"),
  printing: cardPrintingFieldsSchema.omit({ id: true }).superRefine(refinePrintingIdentity),
  replaceExisting: z.boolean(),
});

/**
 * Ajoute une même variante d'impression à toutes les cartes d'une liste
 * d'identifiants.
 *
 * Les cartes touchées sont réindexées immédiatement — et elles seules : les
 * variantes vivent aussi dans le document de recherche, dont dépendent les
 * écrans qui ajoutent un exemplaire depuis un résultat. Sans ça, la variante
 * n'existerait que sur la fiche.
 */
export async function addPrintingToGameCardsAs(
  actorId: string,
  gameId: string,
  input: { cardIds: string; printing: { name: string; foil?: boolean; image?: string }; replaceExisting: boolean }
): Promise<BulkPrintingResult> {
  try {
    const validatedGameId = gameIdSchema.parse(gameId);
    const { cardIds, printing, replaceExisting } = bulkPrintingSchema.parse(input);

    const game = await getGameById(validatedGameId);
    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    const ids = parseCardIdList(cardIds);
    if (ids.length === 0) {
      return { success: false, error: "Aucun identifiant de carte n'a été saisi." };
    }
    if (ids.length > MAX_BULK_CARD_IDS) {
      return {
        success: false,
        error: `${ids.length} identifiants saisis : le maximum est de ${MAX_BULK_CARD_IDS} par envoi.`,
      };
    }

    const outcome = await addPrintingToCards(
      new ObjectId(validatedGameId),
      ids,
      { name: printing.name, foil: printing.foil, image: printing.image || undefined },
      { replaceExisting, editedBy: actorId }
    );

    const touched = [...outcome.added, ...outcome.replaced];
    let warning: string | undefined;

    if (touched.length > 0) {
      const indexConfig = cardIndexFor(game.slug);
      if (!indexConfig) {
        warning = "Ce jeu n'a pas d'index de recherche : la variante n'apparaîtra que sur les fiches de cartes.";
      } else {
        try {
          const index = meilisearch.index(indexConfig.name);
          const cards = await getGameCardsForIndexing(new ObjectId(validatedGameId), touched);
          for (let start = 0; start < cards.length; start += REINDEX_BATCH_SIZE) {
            await index.addDocuments(
              cards.slice(start, start + REINDEX_BATCH_SIZE).map((card) => toSearchDocument(indexConfig, card))
            );
          }
        } catch (error) {
          console.error("Erreur lors de la réindexation des cartes modifiées:", error);
          warning =
            "Les cartes ont été modifiées mais n'ont pas pu être réindexées : la recherche ne montrera pas encore la variante.";
        }
      }

      revalidateCardLists(game.slug ?? game.id);
    }

    return { success: true, outcome, warning };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de l'ajout en masse d'une variante:", error);
    return { success: false, error: "L'ajout de la variante a échoué." };
  }
}
