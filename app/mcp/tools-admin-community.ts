import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { ObjectId } from "mongodb";
import { z } from "zod";

import {
  createLairAs,
  refreshEventsAs,
  revalidateLair,
  updateCalendarModeAs,
  updateLairEventSourcesAs,
  updateLairGamesAs,
  updateLairIdentityAs,
} from "@/lib/admin/lairs";
import { updateGameTournamentDefaultsAs } from "@/lib/admin/tournaments";
import { saveGlossaryAs, saveTranslationAs } from "@/lib/admin/translations";
import { addOwnerToLair, getLairById, removeOwnerFromLair, searchLairsForAdmin } from "@/lib/db/lairs";
import { createAchievement, deleteAchievement, getAllAchievements, updateAchievement } from "@/lib/db/achievements";
import { getCardGlossary } from "@/lib/db/card-translations";
import { getUserById, searchUsersForAdmin } from "@/lib/db/users";
import { STATUS_TONE_KEYS, type StatusTone } from "@/lib/achievements/status-tone";
import { CARD_LANGUAGES } from "@/lib/constants/card-languages";
import { adminUserProfilePath, adminUserTag } from "@/lib/users/admin-search";
import { mergeGlossaryEntries } from "@/lib/mcp/admin";
import { linkLine, mcpLinks } from "@/lib/mcp/links";
import type { Achievement } from "@/lib/types/Achievement";
import type { Lair } from "@/lib/types/Lair";
import { registerJoutesTool, type ToolResult } from "./tool-policy";
import { errorResult, textResult, withToolLogging } from "./tools";
import { adminIdFrom, failure, resolveAdminGame } from "./admin-shared";

/*
 * Outils d'administration de la communauté : joueurs, lieux, règles de
 * tournoi, succès, traductions des cartes. Ils passent par les mêmes
 * fonctions que les écrans `/admin/*` (`lib/admin/*.ts`).
 */

const gameRef = z.string().describe("Le jeu : son nom, son slug ou son identifiant.");

// --- Joueurs -----------------------------------------------------------------

async function handleSearchUsers(args: { query: string }): Promise<ToolResult> {
  const users = await searchUsersForAdmin(args.query, 25);
  if (users.length === 0) {
    return textResult(`Aucun compte ne correspond à « ${args.query} ».`);
  }
  return textResult(
    `${users.length} compte(s) :\n\n` +
      users
        .map((user) => `- ${adminUserTag(user)} — id \`${user.id}\`, profil ${user.isPublicProfile ? "public" : "privé"} — ${mcpLinks.user(adminUserProfilePath(user))}`)
        .join("\n"),
  );
}

// --- Lieux -------------------------------------------------------------------

/** Un lieu désigné par son identifiant ou son nom (privés compris). */
async function resolveLair(ref: string): Promise<{ lair: Lair } | { error: ToolResult }> {
  const trimmed = ref.trim();
  if (ObjectId.isValid(trimmed) && trimmed.length === 24) {
    const lair = await getLairById(trimmed);
    return lair ? { lair } : { error: errorResult(`Aucun lieu d'identifiant « ${trimmed} ».`) };
  }
  const found = await searchLairsForAdmin(trimmed, 6);
  const exact = found.filter((lair) => lair.name.toLowerCase() === trimmed.toLowerCase());
  const candidates = exact.length > 0 ? exact : found;
  if (candidates.length === 1) return { lair: candidates[0] };
  if (candidates.length === 0) return { error: errorResult(`Aucun lieu ne s'appelle « ${trimmed} ».`) };
  return {
    error: errorResult(
      `Plusieurs lieux correspondent à « ${trimmed} » : ${candidates.map((lair) => `${lair.name} (\`${lair.id}\`)`).join(", ")}. Donnez son identifiant.`,
    ),
  };
}

/** Les identifiants des jeux nommés, ou l'erreur qui nomme le premier inconnu. */
async function resolveGameIds(refs: string[]): Promise<{ ids: string[] } | { error: ToolResult }> {
  const ids: string[] = [];
  for (const ref of refs) {
    const resolved = await resolveAdminGame(ref);
    if ("error" in resolved) return resolved;
    ids.push(resolved.game.id);
  }
  return { ids: [...new Set(ids)] };
}

function pointFrom(args: { latitude?: number; longitude?: number }): { type: "Point"; coordinates: [number, number] } | undefined {
  if (args.latitude === undefined || args.longitude === undefined) return undefined;
  return { type: "Point", coordinates: [args.longitude, args.latitude] };
}

async function handleCreateLair(args: {
  name: string;
  address?: string;
  website?: string;
  banner?: string;
  latitude?: number;
  longitude?: number;
  games?: string[];
}): Promise<ToolResult> {
  if ((args.latitude === undefined) !== (args.longitude === undefined)) {
    return errorResult("Donnez la latitude et la longitude ensemble.");
  }
  const games = await resolveGameIds(args.games ?? []);
  if ("error" in games) return games.error;

  const result = await createLairAs({
    name: args.name,
    address: args.address,
    website: args.website,
    banner: args.banner,
    location: pointFrom(args),
    games: games.ids,
    eventsSourceUrls: [],
  });
  if (!result.success || !("lair" in result) || !result.lair) {
    return errorResult(("error" in result && result.error) || "Le lieu n'a pas pu être créé.");
  }
  return textResult(
    `Lieu « ${result.lair.name} » créé (id \`${result.lair.id}\`). Ses sources d'agenda et ses gérants se règlent avec admin_update_lair.` +
      linkLine(mcpLinks.adminLair(result.lair.id)),
  );
}

async function handleUpdateLair(args: {
  lair: string;
  name?: string;
  address?: string;
  website?: string;
  banner?: string;
  latitude?: number;
  longitude?: number;
  games?: string[];
  calendarMode?: "CALENDAR" | "AGENDA" | "CONFERENCE";
  eventSources?: unknown[];
  addOwners?: string[];
  removeOwners?: string[];
}): Promise<ToolResult> {
  const resolved = await resolveLair(args.lair);
  if ("error" in resolved) return resolved.error;
  const lair = resolved.lair;
  const done: string[] = [];
  const stop = (label: string, error?: string) => {
    if (done.length > 0) revalidateLair(lair.id);
    return errorResult(`${label} : ${error ?? "échec de l'enregistrement"}${done.length > 0 ? ` (déjà enregistré : ${done.join(", ")})` : ""}.`);
  };

  if ((args.latitude === undefined) !== (args.longitude === undefined)) {
    return errorResult("Donnez la latitude et la longitude ensemble.");
  }

  const identity = [args.name, args.address, args.website, args.banner, args.latitude];
  if (identity.some((value) => value !== undefined)) {
    // L'écran envoie l'identité entière : ce qui n'est pas donné est relu.
    const result = await updateLairIdentityAs(lair.id, {
      // `|| undefined` : un champ jamais rempli peut valoir `null` en base,
      // que le schéma de la fiche refuserait.
      name: args.name ?? lair.name,
      address: args.address ?? (lair.address || undefined),
      website: args.website ?? (lair.website || undefined),
      banner: args.banner ?? (lair.banner || undefined),
      location: pointFrom(args) ?? (lair.location || undefined),
    });
    if (!result.success) return stop("identité", result.error);
    done.push("identité");
  }

  if (args.games) {
    const games = await resolveGameIds(args.games);
    if ("error" in games) return games.error;
    const result = await updateLairGamesAs(lair.id, games.ids);
    if (!result.success) return stop("jeux", result.error);
    done.push("jeux");
  }

  if (args.calendarMode) {
    const result = await updateCalendarModeAs(lair.id, args.calendarMode);
    if (!result.success) return stop("mode du calendrier", result.error);
    done.push("mode du calendrier");
  }

  if (args.eventSources) {
    const result = await updateLairEventSourcesAs(lair.id, args.eventSources);
    if (!result.success) return stop("sources d'agenda", result.error);
    done.push("sources d'agenda");
  }

  for (const userId of args.addOwners ?? []) {
    const user = ObjectId.isValid(userId) ? await getUserById(userId) : null;
    if (!user) return stop("gérants", `aucun compte d'identifiant « ${userId} » (admin_search_users)`);
    await addOwnerToLair(lair.id, userId);
  }
  for (const userId of args.removeOwners ?? []) {
    await removeOwnerFromLair(lair.id, userId);
  }
  if (args.addOwners?.length || args.removeOwners?.length) {
    revalidateLair(lair.id);
    done.push("gérants");
  }

  if (done.length === 0) return errorResult("Rien à modifier : donnez au moins un champ.");
  return textResult(`« ${args.name ?? lair.name} » mis à jour : ${done.join(", ")}.` + linkLine(mcpLinks.adminLair(lair.id)));
}

async function handleRefreshLairEvents(args: { lair: string }): Promise<ToolResult> {
  const resolved = await resolveLair(args.lair);
  if ("error" in resolved) return resolved.error;
  const result = await refreshEventsAs(resolved.lair.id);
  if (!result.success) return errorResult(`${resolved.lair.name} : ${result.error}`);
  return textResult(`${resolved.lair.name} : ${result.message}` + linkLine(mcpLinks.adminLair(resolved.lair.id)));
}

// --- Règles de tournoi -------------------------------------------------------

async function handleSetTournamentDefaults(args: { game: string; defaults: Record<string, unknown> }): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const result = await updateGameTournamentDefaultsAs(game.id, args.defaults as never);
  const error = failure(result, "Les réglages de tournoi n'ont pas pu être enregistrés.");
  if (error) return error;
  const keys = Object.keys(args.defaults);
  return textResult(
    (keys.length > 0
      ? `Réglages de tournoi par défaut de ${game.name} enregistrés (${keys.join(", ")}). Ils remplacent les précédents.`
      : `${game.name} revient aux réglages de tournoi livrés avec la plateforme.`) +
      linkLine(mcpLinks.adminTournamentDefaults(game.id)),
  );
}

// --- Succès ------------------------------------------------------------------

const achievementFields = {
  name: z.string().min(1).max(100),
  description: z.string().max(500),
  points: z.number().int().min(0).max(10_000),
  category: z.string().max(60).optional(),
  icon: z.string().max(16).optional().describe("Émoji."),
  iconImage: z.string().url().optional().describe("URL d'une image carrée, prioritaire sur l'émoji."),
  isHidden: z.boolean().optional().describe("Caché tant qu'il n'est pas débloqué."),
  isStatus: z.boolean().optional().describe("Statut affiché en badge à côté du pseudonyme (« Fondateur »)."),
  statusTone: z.enum(STATUS_TONE_KEYS as [StatusTone, ...StatusTone[]]).optional().describe(`Teinte du badge : ${STATUS_TONE_KEYS.join(", ")}.`),
};

/** Un succès désigné par son identifiant ou son nom exact. */
async function resolveAchievement(ref: string): Promise<{ achievement: Achievement } | { error: ToolResult }> {
  const all = await getAllAchievements();
  const trimmed = ref.trim();
  const achievement =
    all.find((item) => item.id === trimmed) ?? all.find((item) => item.name.toLowerCase() === trimmed.toLowerCase());
  if (achievement) return { achievement };
  return {
    error: errorResult(
      `Aucun succès « ${trimmed} ». Succès existants : ${all.map((item) => `${item.name} (\`${item.id}\`)`).join(", ") || "aucun"}.`,
    ),
  };
}

async function handleCreateAchievement(args: Omit<Achievement, "id">): Promise<ToolResult> {
  const created = await createAchievement(args as Omit<Achievement, "id">);
  return textResult(`Succès « ${created.name} » créé (id \`${created.id}\`, ${created.points} points).` + linkLine(mcpLinks.adminAchievement(created.id)));
}

async function handleUpdateAchievement(args: { achievement: string } & Partial<Omit<Achievement, "id">>): Promise<ToolResult> {
  const resolved = await resolveAchievement(args.achievement);
  if ("error" in resolved) return resolved.error;
  const set = Object.fromEntries(
    Object.entries(args).filter(([key, value]) => key !== "achievement" && value !== undefined),
  );
  if (Object.keys(set).length === 0) return errorResult("Rien à modifier : donnez au moins un champ.");
  await updateAchievement(resolved.achievement.id, set);
  return textResult(
    `Succès « ${(set.name as string | undefined) ?? resolved.achievement.name} » modifié (${Object.keys(set).join(", ")}).` +
      linkLine(mcpLinks.adminAchievement(resolved.achievement.id)),
  );
}

async function handleDeleteAchievement(args: { achievement: string }): Promise<ToolResult> {
  const resolved = await resolveAchievement(args.achievement);
  if ("error" in resolved) return resolved.error;
  await deleteAchievement(resolved.achievement.id);
  return textResult(
    `Succès « ${resolved.achievement.name} » supprimé, et retiré des joueurs qui l'avaient débloqué.` + linkLine(mcpLinks.adminAchievements()),
  );
}

// --- Traductions -------------------------------------------------------------

async function handleSaveCardTranslation(
  args: { game: string; lang: string; cardId: string; name?: string; text?: string; status: "draft" | "done" },
  ctx: ServerContext,
): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const result = await saveTranslationAs(adminIdFrom(ctx), game.id, args.lang, args.cardId, {
    name: args.name,
    text: args.text,
    status: args.status,
  });
  const error = failure(result, "La traduction n'a pas pu être enregistrée.");
  if (error) return error;
  return textResult(
    `Traduction ${args.lang} de \`${args.cardId}\` enregistrée (${args.status === "done" ? "terminée" : "brouillon"})` +
      (result.shared ? `, et recopiée sur ${result.shared} autre(s) carte(s) du même nom` : "") +
      "." +
      (result.warning ? `\n\nAttention : ${result.warning}` : "") +
      linkLine(mcpLinks.adminTranslations(game.id, args.lang, args.cardId)),
  );
}

async function handleUpdateGlossary(
  args: { game: string; lang: string; field: string; entries: { en: string; value: string; reminder?: string }[]; replace: boolean },
  ctx: ServerContext,
): Promise<ToolResult> {
  const resolved = await resolveAdminGame(args.game);
  if ("error" in resolved) return resolved.error;
  const game = resolved.game;
  const existing = (await getCardGlossary(new ObjectId(game.id), args.lang)).filter((entry) => entry.field === args.field);
  const entries = mergeGlossaryEntries(existing, args.entries, args.replace);
  const result = await saveGlossaryAs(adminIdFrom(ctx), game.id, args.lang, args.field, entries);
  const error = failure(result, "Le glossaire n'a pas pu être enregistré.");
  if (error) return error;
  return textResult(
    `Glossaire ${args.lang} « ${args.field} » de ${game.name} : ${entries.length} terme(s)` +
      (args.replace ? " (catégorie remplacée)." : `, dont ${args.entries.length} ajouté(s) ou corrigé(s).`) +
      " Un terme sans traduction ni rappel n'est pas gardé." +
      linkLine(mcpLinks.adminGlossary(game.id, args.lang)),
  );
}

export function registerAdminCommunityTools(server: McpServer) {
  registerJoutesTool(server, "admin_search_users", {
    title: "Chercher un joueur",
    description:
      "Retrouver un compte par son pseudonyme, son tag complet « Pseudo#1234 » ou son identifiant. Les adresses e-mail ne sont ni affichées ni cherchables.",
    inputSchema: { query: z.string().min(1) },
  }, withToolLogging("admin_search_users", handleSearchUsers));

  const coordinates = {
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  };

  registerJoutesTool(server, "admin_create_lair", {
    title: "Créer un lieu",
    description: "Ajouter un lieu (boutique, association, bar à jeux) à l'annuaire, comme /admin/lairs.",
    inputSchema: {
      name: z.string(),
      address: z.string().optional(),
      website: z.string().optional(),
      banner: z.string().optional().describe("URL de la bannière."),
      ...coordinates,
      games: z.array(z.string()).optional().describe("Jeux proposés : noms, slugs ou identifiants."),
    },
  }, withToolLogging("admin_create_lair", handleCreateLair));

  registerJoutesTool(server, "admin_update_lair", {
    title: "Modifier un lieu",
    description:
      "Modifier un lieu : identité, jeux proposés, mode du calendrier, sources d'agenda, gérants. Seuls les champs donnés changent ; `games` et `eventSources` remplacent toute la liste.",
    inputSchema: {
      lair: z.string().describe("Le lieu : son identifiant ou son nom."),
      name: z.string().optional(),
      address: z.string().optional(),
      website: z.string().optional(),
      banner: z.string().optional(),
      ...coordinates,
      games: z.array(z.string()).optional().describe("Jeux proposés : noms, slugs ou identifiants. Remplace la liste."),
      calendarMode: z.enum(["CALENDAR", "AGENDA", "CONFERENCE"]).optional(),
      eventSources: z
        .array(z.record(z.string(), z.unknown()))
        .optional()
        .describe(
          "Sources d'agenda, au format de /admin/lairs : { url, type: IA | MAPPING | HTML | HOBBYNEXT | RIFTBOUND, instructions?, mappingConfig?, htmlConfig?, hobbynextConfig?: { ownerId }, riftboundConfig?: { organizerId }, gameAliases? }. Remplace la liste ; [] les retire toutes.",
        ),
      addOwners: z.array(z.string()).optional().describe("Identifiants de comptes à ajouter aux gérants (admin_search_users)."),
      removeOwners: z.array(z.string()).optional().describe("Identifiants de comptes à retirer des gérants."),
    },
  }, withToolLogging("admin_update_lair", handleUpdateLair));

  registerJoutesTool(server, "admin_refresh_lair_events", {
    title: "Relire l'agenda d'un lieu",
    description: "Relire toutes les sources d'agenda d'un lieu maintenant et mettre ses évènements à jour, sans attendre le passage automatique.",
    inputSchema: { lair: z.string().describe("Le lieu : son identifiant ou son nom.") },
  }, withToolLogging("admin_refresh_lair_events", handleRefreshLairEvents));

  registerJoutesTool(server, "admin_set_tournament_defaults", {
    title: "Régler les tournois d'un jeu",
    description:
      "Réglages de tournoi par défaut d'un jeu, proposés aux organisateurs. Remplace les réglages précédents ; un champ absent revient au preset livré avec le jeu, et {} remet tout par défaut.",
    inputSchema: {
      game: gameRef,
      defaults: z
        .record(z.string(), z.unknown())
        .describe(
          "Champs possibles : statsPresetKey (clé ou null), tiebreakers (liste de départages), fixedScoring { win, loss, draw }, swissPairing, bestOf (1 à 9), resultMode, requireMatchStats (booléen), scenarios (liste).",
        ),
    },
  }, withToolLogging("admin_set_tournament_defaults", handleSetTournamentDefaults));

  registerJoutesTool(server, "admin_create_achievement", {
    title: "Créer un succès",
    description: "Créer un succès (ou un statut affiché à côté du pseudonyme), comme /admin/achievements.",
    inputSchema: achievementFields,
  }, withToolLogging("admin_create_achievement", handleCreateAchievement));

  registerJoutesTool(server, "admin_update_achievement", {
    title: "Modifier un succès",
    description: "Modifier un succès. Seuls les champs donnés changent.",
    inputSchema: {
      achievement: z.string().describe("Le succès : son identifiant ou son nom exact."),
      name: achievementFields.name.optional(),
      description: achievementFields.description.optional(),
      points: achievementFields.points.optional(),
      category: achievementFields.category,
      icon: achievementFields.icon,
      iconImage: achievementFields.iconImage,
      isHidden: achievementFields.isHidden,
      isStatus: achievementFields.isStatus,
      statusTone: achievementFields.statusTone,
    },
  }, withToolLogging("admin_update_achievement", handleUpdateAchievement));

  registerJoutesTool(server, "admin_delete_achievement", {
    title: "Supprimer un succès",
    description: "Supprimer un succès, et le retirer à tous les joueurs qui l'avaient débloqué. Demandez confirmation à l'utilisateur avant.",
    inputSchema: { achievement: z.string().describe("Le succès : son identifiant ou son nom exact.") },
  }, withToolLogging("admin_delete_achievement", handleDeleteAchievement));

  const lang = z.string().describe(`Langue de la traduction : ${CARD_LANGUAGES.join(", ")}.`);

  registerJoutesTool(server, "admin_save_card_translation", {
    title: "Traduire une carte",
    description:
      "Enregistrer la traduction du nom et du texte d'une carte, comme /admin/translations. Les autres cartes du même nom reçoivent la même traduction.",
    inputSchema: {
      game: gameRef,
      lang,
      cardId: z.string(),
      name: z.string().optional().describe("Nom traduit."),
      text: z.string().optional().describe("Texte traduit."),
      status: z.enum(["draft", "done"]).default("done").describe("« draft » : à relire ; « done » : terminée."),
    },
  }, withToolLogging("admin_save_card_translation", handleSaveCardTranslation));

  registerJoutesTool(server, "admin_update_glossary", {
    title: "Modifier le glossaire de traduction",
    description:
      "Ajouter ou corriger des termes du glossaire d'un jeu (mots-clés, types, domaines…), qui traduit les attributs des cartes à l'affichage. Les termes donnés se posent sur ceux qui existent ; `replace` remplace toute la catégorie.",
    inputSchema: {
      game: gameRef,
      lang,
      field: z.string().describe("Catégorie : `keyword` pour les mots-clés, sinon la clé de l'attribut traduit (`type`, `tags`, `domain`…)."),
      entries: z
        .array(
          z.object({
            en: z.string().describe("Le terme anglais, tel qu'imprimé."),
            value: z.string().describe("Sa traduction ; vide pour le laisser tel quel."),
            reminder: z.string().optional().describe("Mots-clés seulement : le texte de rappel traduit, sans parenthèses."),
          }),
        )
        .min(1),
      replace: z.boolean().default(false),
    },
  }, withToolLogging("admin_update_glossary", handleUpdateGlossary));
}
