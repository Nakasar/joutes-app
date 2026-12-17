import { joutesBaseUrl } from "@/lib/notifications/discord-message";

/**
 * Les pages où voir ce qu'un outil MCP vient de créer ou de modifier.
 *
 * Un outil qui écrit renvoie toujours l'adresse absolue de l'élément touché :
 * l'assistant peut la donner telle quelle, et l'utilisateur vérifie d'un clic
 * ce qui a été fait en son nom. Les chemins sont ceux de la langue par défaut
 * (sans préfixe), le site redirige ensuite selon la langue du visiteur.
 */

type Env = Record<string, string | undefined>;

export function joutesUrl(path: string, env: Env = process.env): string {
    return `${joutesBaseUrl(env).replace(/\/+$/, "")}${path}`;
}

const segment = encodeURIComponent;

export const mcpLinks = {
    event: (eventId: string, env?: Env) => joutesUrl(`/events/${segment(eventId)}`, env),
    lair: (lairId: string, env?: Env) => joutesUrl(`/lairs/${segment(lairId)}`, env),
    game: (gameSlugOrId: string, env?: Env) => joutesUrl(`/games/${segment(gameSlugOrId)}`, env),
    /** La fiche d'un produit, ouverte sur le catalogue du jeu (son suivi, connecté). */
    product: (gameSlugOrId: string, productId: string, env?: Env) =>
        joutesUrl(`/games/${segment(gameSlugOrId)}/products?product=${segment(productId)}`, env),
    collection: (gameSlugOrId: string, playGroupId?: string, env?: Env) =>
        joutesUrl(
            playGroupId
                ? `/play-groups/${segment(playGroupId)}/collection/${segment(gameSlugOrId)}`
                : `/collection/${segment(gameSlugOrId)}`,
            env,
        ),
    boosters: (gameSlugOrId: string, env?: Env) => joutesUrl(`/collection/${segment(gameSlugOrId)}/boosters`, env),
    booster: (gameSlugOrId: string, boosterId: string, env?: Env) =>
        joutesUrl(`/collection/${segment(gameSlugOrId)}/boosters/${segment(boosterId)}`, env),
    /** Mes personnages de jeu de rôle, une fiche, un modèle de fiche dans l'éditeur. */
    characters: (env?: Env) => joutesUrl(`/characters`, env),
    character: (characterId: string, env?: Env) => joutesUrl(`/characters/${segment(characterId)}`, env),
    sheetTemplate: (templateId: string, env?: Env) => joutesUrl(`/characters/templates/${segment(templateId)}`, env),
    /** Une campagne : dans son groupe, ou sa page à elle quand elle est entre amis (sans groupe). */
    campaign: (playGroupId: string | undefined, campaignId: string, env?: Env) =>
        playGroupId
            ? joutesUrl(`/play-groups/${segment(playGroupId)}?view=characters&campaign=${segment(campaignId)}`, env)
            : joutesUrl(`/campaigns/${segment(campaignId)}`, env),
    wishlist: (wishlistId: string, env?: Env) => joutesUrl(`/wishlists/${segment(wishlistId)}`, env),
    playGroup: (playGroupId: string, env?: Env) => joutesUrl(`/play-groups/${segment(playGroupId)}`, env),
    tournament: (tournamentId: string, env?: Env) => joutesUrl(`/tournaments/${segment(tournamentId)}/organizer`, env),
    /** Le portail joueur : sa table, son adversaire, son classement. */
    tournamentPlayer: (tournamentId: string, env?: Env) => joutesUrl(`/tournaments/${segment(tournamentId)}/player`, env),
    tournamentRound: (tournamentId: string, roundId: string, env?: Env) =>
        joutesUrl(`/tournaments/${segment(tournamentId)}/organizer/rounds/${segment(roundId)}/matches`, env),
    tournamentPlayerSheet: (tournamentId: string, playerId: string, env?: Env) =>
        joutesUrl(`/tournaments/${segment(tournamentId)}/organizer/players/${segment(playerId)}`, env),
    tournamentLive: (tournamentId: string, env?: Env) => joutesUrl(`/tournaments/${segment(tournamentId)}/organizer/live`, env),
    tournamentPlayers: (tournamentId: string, env?: Env) =>
        joutesUrl(`/tournaments/${segment(tournamentId)}/organizer/players`, env),
    /** La page Méta d'un jeu, avec les filtres de l'adresse (onglet, période, légende…). */
    meta: (gameSlugOrId: string, query: Record<string, string | undefined> = {}, env?: Env) => {
        const params = new URLSearchParams(
            Object.entries(query).filter((entry): entry is [string, string] => typeof entry[1] === "string" && entry[1] !== ""),
        ).toString();
        return joutesUrl(`/games/${segment(gameSlugOrId)}/meta${params ? `?${params}` : ""}`, env);
    },
    metaTournament: (gameSlugOrId: string, date: string, slug: string, env?: Env) =>
        joutesUrl(`/games/${segment(gameSlugOrId)}/meta/tournois/${segment(date)}/${segment(slug)}`, env),
    deck: (deckId: string, env?: Env) => joutesUrl(`/decks/${segment(deckId)}`, env),
    /** Une ressource de la librairie (scénario maison, aide de jeu, guide…). */
    libraryResource: (resourceId: string, env?: Env) => joutesUrl(`/library/${segment(resourceId)}`, env),
    libraryCollection: (collectionId: string, env?: Env) => joutesUrl(`/library/collections/${segment(collectionId)}`, env),
    /** « Mes decks ». */
    decks: (env?: Env) => joutesUrl(`/decks`, env),
    deckEdit: (deckId: string, env?: Env) => joutesUrl(`/decks/${segment(deckId)}/edit`, env),
    /** Une actualité ; `path` vient de `newsPath`, qui choisit l'adresse de la langue. */
    news: (path: string, env?: Env) => joutesUrl(path, env),
    /**
     * Un errata n'a pas de page à lui : il s'affiche sur la fiche de chacune de
     * ses cartes. Le lien mène à la première, avec une ancre sur l'errata.
     */
    errata: (errataId: string, gameSlugOrId: string, cardId: string, env?: Env) =>
        joutesUrl(`/games/${segment(gameSlugOrId)}/cards/${segment(cardId)}#errata-${segment(errataId)}`, env),
    /** La fiche publique d'une carte. */
    card: (gameSlugOrId: string, cardId: string, env?: Env) =>
        joutesUrl(`/games/${segment(gameSlugOrId)}/cards/${segment(cardId)}`, env),
    /** Un profil joueur ; `path` vient de `adminUserProfilePath`. */
    user: (path: string, env?: Env) => joutesUrl(path, env),
    // Les écrans d'administration, où vérifier ce qu'un outil `admin_*` a écrit.
    adminGame: (gameSlugOrId: string, env?: Env) => joutesUrl(`/admin/games/${segment(gameSlugOrId)}`, env),
    adminProduct: (gameId: string, productId?: string, env?: Env) =>
        joutesUrl(`/admin/products?gameId=${segment(gameId)}${productId ? `&productId=${segment(productId)}` : ""}`, env),
    adminCard: (gameId: string, cardId?: string, env?: Env) =>
        joutesUrl(`/admin/cards?gameId=${segment(gameId)}${cardId ? `&cardId=${segment(cardId)}` : ""}`, env),
    adminTranslations: (gameId: string, lang: string, cardId?: string, env?: Env) =>
        joutesUrl(
            `/admin/translations?gameId=${segment(gameId)}&lang=${segment(lang)}${cardId ? `&cardId=${segment(cardId)}` : ""}`,
            env,
        ),
    adminGlossary: (gameId: string, lang: string, env?: Env) =>
        joutesUrl(`/admin/translations/glossary?gameId=${segment(gameId)}&lang=${segment(lang)}`, env),
    adminDailyQuiz: (gameSlugOrId: string, view?: string, env?: Env) =>
        joutesUrl(`/admin/quiz-du-jour?jeu=${segment(gameSlugOrId)}${view ? `&vue=${segment(view)}` : ""}`, env),
    adminDailyQuestion: (questionId: string, env?: Env) => joutesUrl(`/admin/quiz-du-jour/${segment(questionId)}`, env),
    adminLair: (lairId: string, env?: Env) => joutesUrl(`/admin/lairs/${segment(lairId)}`, env),
    adminTournamentDefaults: (gameId: string, env?: Env) => joutesUrl(`/admin/tournaments/${segment(gameId)}`, env),
    adminAchievement: (achievementId: string, env?: Env) =>
        joutesUrl(`/admin/achievements/${segment(achievementId)}/edit`, env),
    adminAchievements: (env?: Env) => joutesUrl(`/admin/achievements`, env),
    adminReports: (env?: Env) => joutesUrl(`/admin/reports`, env),
    adminContributions: (env?: Env) => joutesUrl(`/admin/contributions`, env),
    /** Mes contributions : où suivre ses propositions. */
    myContributions: (env?: Env) => joutesUrl(`/account?tab=contributions`, env),
    /** La file de relecture, ouverte sur une proposition. */
    reviewProposal: (proposalId: string, env?: Env) => joutesUrl(`/contributions/relire?p=${segment(proposalId)}`, env),
};

/** La ligne ajoutée au texte de la réponse, à la manière de `check_deck`. */
export function linkLine(url: string): string {
    return `\n\nLien : ${url}`;
}
