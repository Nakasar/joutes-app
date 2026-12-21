import "server-only";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  gameSchema,
  gameIdSchema,
  gameFeaturesSchema,
  gameDeckBuilderSchema,
  gameLinksSchema,
  gameBoosterTypesSchema,
  gameLanguagesSchema,
} from "@/lib/schemas/game.schema.ts";
import * as gamesDb from "@/lib/db/games.ts";
import { mergeGameFeatures, type GameFeatureKey } from "@/lib/constants/game-features.ts";
import type { GamePortalConfig } from "@/lib/games/portal-config.ts";

/*
 * Écrire la fiche d'un jeu, sans la porte.
 *
 * Partagé par les actions de `/admin/games` et par les outils MCP
 * d'administration. Qui appelle ces fonctions a déjà vérifié que l'appelant
 * est administrateur.
 *
 * Le catalogue public est en cache sous `GAMES_CACHE_TAG` : ces fonctions ne
 * l'invalident **pas**, parce que la manière dépend de l'appelant. Une action
 * serveur appelle `updateTag` (l'écran qui vient d'écrire relit aussitôt), un
 * gestionnaire de route n'y a pas droit et appelle `revalidateTag(…, { expire: 0 })`.
 * Chaque appelant le fait après un succès.
 */

export type GameFormData = {
  name: string;
  slug?: string;
  icon?: string;
  banner?: string;
  description: string;
  type: string;
  accentColor?: string | null;
  portalConfig?: GamePortalConfig | null;
  features?: Partial<Record<GameFeatureKey, boolean>>;
};

export async function createGameAs(data: GameFormData) {
  try {
    // Valider les données avec Zod
    const validatedData = gameSchema.parse(data);

    const newGame = await gamesDb.createGame({
      ...validatedData,
      accentColor: validatedData.accentColor || undefined,
      portalConfig: validatedData.portalConfig || undefined,
      features: mergeGameFeatures(validatedData.features, undefined),
      metadata: {},
      images: { banner: validatedData.banner },
      longDescription: "",
      color: '#FFFFFF',
      note: {},
      gallery: [],
      links: {},
      stats: {
        communityRating: 0,
        popularityScore: 0,
      },
    });
    revalidatePath("/admin/games");
    revalidatePath(`/games`);
    revalidatePath(`/games/${newGame.slug ?? newGame.id}`);
    
    return { success: true, game: newGame };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { 
        success: false, 
        error: error.issues[0]?.message || "Données invalides" 
      };
    }
    console.error("Erreur lors de la création du jeu:", error);
    return { success: false, error: "Erreur lors de la création du jeu" };
  }
}

export async function updateGameAs(id: string, data: GameFormData) {
  try {
    // Valider l'ID
    const validatedId = gameIdSchema.parse(id);
    
    // Valider les données avec Zod
    const validatedData = gameSchema.parse(data);

    const game = await gamesDb.getGameById(id);

    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    // Absent = conserver l'accent en place ; chaîne vide ou null = revenir au défaut.
    const nextAccentColor =
      validatedData.accentColor === undefined
        ? game.accentColor
        : validatedData.accentColor === null
          ? ""
          : validatedData.accentColor;

    // Absent = conserver la configuration du portail ; null = revenir au choix automatique.
    const nextPortalConfig =
      validatedData.portalConfig === undefined
        ? game.portalConfig
        : validatedData.portalConfig === null
          ? undefined
          : validatedData.portalConfig;

    const updated = await gamesDb.updateGame(validatedId, {
      ...validatedData,
      accentColor: nextAccentColor,
      portalConfig: nextPortalConfig,
      features: mergeGameFeatures(validatedData.features, game.features),
    });
    
    if (!updated) {
      return { success: false, error: "Jeu non trouvé" };
    }
    
    revalidatePath("/admin/games");
    // La fiche d'administration est adressée par le slug : changer celui-ci
    // laisse l'ancienne adresse en cache, la nouvelle n'ayant jamais été rendue.
    revalidatePath(`/admin/games/${game.slug ?? game.id}`);
    revalidatePath(`/admin/games/${validatedData.slug ?? game.id}`);
    revalidatePath("/admin/lairs");
    revalidatePath(`/games`);
    revalidatePath(`/games/${game.slug ?? game.id}`);
    revalidatePath(`/games/${validatedData.slug ?? game.id}`);

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { 
        success: false, 
        error: error.issues[0]?.message || "Données invalides" 
      };
    }
    console.error("Erreur lors de la modification du jeu:", error);
    return { success: false, error: "Erreur lors de la modification du jeu" };
  }
}

/**
 * Les seuls fanions de fonctionnalités, sans le reste de la fiche.
 *
 * Un onglet qui n'affiche que les cases à cocher ne doit pas avoir à renvoyer
 * le nom et la description du jeu pour satisfaire `gameSchema` : il les
 * réécrirait à l'identique, et une modification faite entre-temps depuis un
 * autre onglet serait perdue.
 */
export async function updateGameFeaturesAs(
  id: string,
  features: Partial<Record<GameFeatureKey, boolean>>
) {
  try {
    const validatedId = gameIdSchema.parse(id);
    const validatedFeatures = gameFeaturesSchema.parse(features);

    const game = await gamesDb.getGameById(validatedId);

    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    await gamesDb.updateGame(validatedId, {
      features: mergeGameFeatures(validatedFeatures, game.features),
    });

    revalidatePath("/admin/games");
    revalidatePath(`/admin/games/${game.slug ?? game.id}`);
    revalidatePath(`/games`);
    revalidatePath(`/games/${game.slug ?? game.id}`);

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Données invalides" };
    }
    console.error("Erreur lors de la mise à jour des fonctionnalités:", error);
    return { success: false, error: "Erreur lors de la mise à jour des fonctionnalités" };
  }
}

/**
 * Réglages du deck builder.
 *
 * Une liste de zones vide vaut retrait du champ : c'est le seul moyen de rendre
 * un jeu aux zones livrées avec la plateforme après les avoir réglées, et un
 * `deckBuilder: { zones: [] }` laissé en base donnerait un éditeur sans aucune
 * zone où poser une carte.
 */
export async function setGameDeckBuilderAs(id: string, deckBuilder: unknown) {
  try {
    const validatedId = gameIdSchema.parse(id);
    const validated = gameDeckBuilderSchema.parse(deckBuilder);

    const game = await gamesDb.getGameById(validatedId);

    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    const updated = await gamesDb.setGameDeckBuilder(
      validatedId,
      validated.zones.length > 0 ? validated : null
    );

    if (!updated) {
      return { success: false, error: "Jeu non trouvé" };
    }

    revalidatePath("/admin/games");
    revalidatePath(`/admin/games/${game.slug ?? game.id}`);
    // Les decks affichent leurs zones : la fiche et l'éditeur les relisent.
    revalidatePath("/decks");

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Réglages invalides" };
    }
    console.error("Erreur lors de la mise à jour du deck builder:", error);
    return { success: false, error: "Erreur lors de la mise à jour du deck builder" };
  }
}

/**
 * Le site de l'éditeur et ses réseaux.
 *
 * Une action à part de `updateGame`, comme les fonctionnalités et le deck
 * builder : chaque onglet n'envoie que ses champs, et deux onglets ouverts côte
 * à côte ne se recouvrent donc pas.
 *
 * Le direct de l'éditeur n'est **pas** rafraîchi ici. Changer l'adresse de la
 * chaîne demande un appel d'API pour la résoudre, et le faire dans une action
 * de formulaire ferait attendre l'enregistrement pour un résultat que le tour
 * de cron suivant obtient de toute façon. Voir `docs/GAME_LIVES.md`.
 */
export async function updateGameLinksAs(id: string, links: unknown) {
  try {
    const validatedId = gameIdSchema.parse(id);
    const validatedLinks = gameLinksSchema.parse(links);

    const game = await gamesDb.getGameById(validatedId);

    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    const updated = await gamesDb.setGameLinks(validatedId, validatedLinks);

    if (!updated) {
      return { success: false, error: "Jeu non trouvé" };
    }

    revalidatePath("/admin/games");
    revalidatePath(`/admin/games/${game.slug ?? game.id}`);
    revalidatePath(`/games/${game.slug ?? game.id}`);

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return {
        success: false,
        error: error.issues[0]?.message || "Données invalides",
      };
    }
    console.error("Erreur lors de la mise à jour des liens du jeu:", error);
    return { success: false, error: "Erreur lors de la mise à jour des liens" };
  }
}

/**
 * Types de boosters proposés à la saisie d'un booster.
 *
 * `null` rend le jeu à la liste livrée avec la plateforme ; une liste, même
 * vide, la remplace (vide = seulement « Autre »). Les boosters déjà enregistrés
 * ne sont pas touchés : un type retiré reste affiché sur ceux qui le portent.
 */
export async function setGameBoosterTypesAs(id: string, boosterTypes: unknown) {
  try {
    const validatedId = gameIdSchema.parse(id);
    const validated = boosterTypes === null ? null : gameBoosterTypesSchema.parse(boosterTypes);

    const game = await gamesDb.getGameById(validatedId);

    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    const updated = await gamesDb.setGameBoosterTypes(validatedId, validated);

    if (!updated) {
      return { success: false, error: "Jeu non trouvé" };
    }

    revalidatePath("/admin/games");
    revalidatePath(`/admin/games/${game.slug ?? game.id}`);

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Types de boosters invalides" };
    }
    console.error("Erreur lors de la mise à jour des types de boosters:", error);
    return { success: false, error: "Erreur lors de la mise à jour des types de boosters" };
  }
}

/**
 * Langues dans lesquelles les cartes du jeu sont imprimées.
 *
 * `null` rend le jeu aux langues présentes à son catalogue. Les boosters et
 * exemplaires déjà enregistrés gardent leur langue, même retirée de la liste.
 */
export async function setGameLanguagesAs(id: string, languages: unknown) {
  try {
    const validatedId = gameIdSchema.parse(id);
    const validated = languages === null ? null : gameLanguagesSchema.parse(languages);

    const game = await gamesDb.getGameById(validatedId);

    if (!game) {
      return { success: false, error: "Jeu non trouvé" };
    }

    const updated = await gamesDb.setGameLanguages(validatedId, validated);

    if (!updated) {
      return { success: false, error: "Jeu non trouvé" };
    }

    revalidatePath("/admin/games");
    revalidatePath(`/admin/games/${game.slug ?? game.id}`);

    return { success: true };
  } catch (error) {
    if (error instanceof z.ZodError) {
      return { success: false, error: error.issues[0]?.message || "Langues invalides" };
    }
    console.error("Erreur lors de la mise à jour des langues du jeu:", error);
    return { success: false, error: "Erreur lors de la mise à jour des langues" };
  }
}
