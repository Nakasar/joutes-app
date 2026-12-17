import type {
    CallToolResult,
    McpServer,
    ServerContext,
    ToolAnnotations,
} from "@modelcontextprotocol/server";
import { z } from "zod";
import { RESOURCE_URI_META_KEY } from "@modelcontextprotocol/ext-apps/server";
import { isAdminUserId } from "@/lib/admin/access";

/**
 * Ce que chaque outil MCP exige et ce qu'il touche, en un seul tableau.
 *
 * Avant, l'information était éparpillée : quelques descriptions disaient
 * « réservé aux organisateurs », la plupart ne disaient rien, et un client ne
 * pouvait savoir qu'un outil demandait un compte qu'en l'appelant. Ici, chaque
 * outil déclare deux choses, et tout le reste en découle :
 *
 * - `access` — qui peut l'appeler. Devient le `_meta.securitySchemes` de
 *   l'outil, une phrase à la fin de sa description, le refus d'un appel
 *   anonyme dans `registerJoutesTool`, et le 401 que `route.ts` renvoie avant
 *   même d'ouvrir le serveur.
 * - `effect` — ce qu'il fait aux données. Devient les annotations du
 *   protocole (`readOnlyHint`, `destructiveHint`, `idempotentHint`), sur
 *   lesquelles les clients décident de demander confirmation ou non.
 *
 * Un outil absent du tableau ne s'enregistre pas : le type de `name` dans
 * `registerJoutesTool` l'interdit à la compilation.
 */

/**
 * - `public` : répond à tous, jeton ou non, et pareil pour tous.
 * - `optional` : répond sans jeton ; avec, il voit en plus ce que l'utilisateur
 *   a le droit de voir (agenda personnalisé, wishlist privée).
 * - `account` : exige un compte Joutes (clé API `jts_…` ou jeton OAuth). Les
 *   droits plus fins — propriétaire du lieu, organisateur du tournoi,
 *   modérateur des erratas — restent vérifiés par l'outil lui-même.
 * - `admin` : réservé aux administrateurs (ceux qui ouvrent `/admin`). Ces
 *   outils ne sont **même pas listés** pour les autres : `route.ts` ne les
 *   enregistre que sur le serveur servi à un administrateur. Chaque appel
 *   revérifie tout de même le droit, au cas où.
 */
export type ToolAccess = "public" | "optional" | "account" | "admin";

/**
 * - `read` : ne modifie rien.
 * - `create` : ajoute sans rien écraser.
 * - `update` : écrase des valeurs existantes.
 * - `delete` : retire des données.
 */
export type ToolEffect = "read" | "create" | "update" | "delete";

export type ToolPolicy = {
    access: ToolAccess;
    effect: ToolEffect;
    /**
     * Rappeler l'outil avec les mêmes arguments ne change rien de plus.
     * Par défaut : vrai pour `update`, faux pour `create` et `delete`.
     */
    idempotent?: boolean;
    /** L'outil va chercher des données hors de Joutes (défaut : non). */
    openWorld?: boolean;
};

export const TOOL_POLICIES = {
    // Évènements, lieux, jeux
    search_events: { access: "optional", effect: "read" },
    search_lairs: { access: "public", effect: "read" },
    list_games: { access: "public", effect: "read" },
    create_event: { access: "account", effect: "create" },
    follow_lair: { access: "account", effect: "create", idempotent: true },
    add_game: { access: "account", effect: "create", idempotent: true },

    // Cartes, règles, erratas
    search_card: { access: "public", effect: "read" },
    search_rules: { access: "public", effect: "read" },
    get_rule: { access: "public", effect: "read" },
    check_deck: { access: "public", effect: "read", openWorld: true },
    riftbound_judge_simulate: { access: "public", effect: "read" },
    riftbound_judge_review: { access: "account", effect: "read" },
    swu_judge_simulate: { access: "public", effect: "read" },
    swu_judge_review: { access: "account", effect: "read" },
    create_errata: { access: "account", effect: "create" },
    update_errata: { access: "account", effect: "update" },
    vote_errata: { access: "account", effect: "update" },

    // Collection
    get_collection: { access: "account", effect: "read" },
    add_card_to_collection: { access: "account", effect: "create" },
    remove_card_from_collection: { access: "account", effect: "delete" },

    // Boosters de la collection
    list_boosters: { access: "account", effect: "read" },
    get_booster: { access: "account", effect: "read" },
    create_booster: { access: "account", effect: "create" },
    update_booster: { access: "account", effect: "update" },
    add_cards_to_booster: { access: "account", effect: "create" },
    update_booster_card: { access: "account", effect: "update" },
    remove_cards_from_booster: { access: "account", effect: "delete" },
    add_booster_to_collection: { access: "account", effect: "create" },
    remove_booster_from_collection: { access: "account", effect: "delete" },
    delete_booster: { access: "account", effect: "delete" },

    // Suivi des livres de jeu de rôle (#457, #460)
    get_product_tracking: { access: "account", effect: "read" },
    update_product_tracking: { access: "account", effect: "update" },
    log_product_play: { access: "account", effect: "create" },

    // Fiches de personnage de jeu de rôle
    list_my_characters: { access: "account", effect: "read" },
    get_character: { access: "account", effect: "read" },
    create_character: { access: "account", effect: "create" },
    update_character: { access: "account", effect: "update" },
    list_sheet_templates: { access: "account", effect: "read" },
    get_campaign_table: { access: "account", effect: "read" },
    close_campaign_session: { access: "account", effect: "update" },

    // Librairie de ressources (scénarios maison, aides de jeu, guides…)
    search_library: { access: "optional", effect: "read" },
    get_library_resource: { access: "optional", effect: "read" },
    list_my_library: { access: "account", effect: "read" },
    create_library_resource: { access: "account", effect: "create" },
    update_library_resource: { access: "account", effect: "update" },
    favorite_library_resource: { access: "account", effect: "update", idempotent: true },
    review_library_resource: { access: "account", effect: "create" },
    get_library_collection: { access: "optional", effect: "read" },
    create_library_collection: { access: "account", effect: "create" },
    add_to_library_collection: { access: "account", effect: "update" },

    // Wishlists
    list_wishlists: { access: "account", effect: "read" },
    get_wishlist: { access: "optional", effect: "read" },
    create_wishlist: { access: "account", effect: "create" },
    add_card_to_wishlist: { access: "account", effect: "create" },
    remove_card_from_wishlist: { access: "account", effect: "delete" },

    // Groupes de jeu
    list_play_groups: { access: "account", effect: "read" },
    create_play_group: { access: "account", effect: "create" },
    invite_to_play_group: { access: "account", effect: "create" },
    list_play_group_decks: { access: "account", effect: "read" },
    get_play_group_tournaments: { access: "account", effect: "read" },
    get_play_group_meta: { access: "account", effect: "read" },

    // Commentaires de deck et résultats de tournoi
    get_deck_comments: { access: "account", effect: "read" },
    add_deck_comment: { access: "account", effect: "create" },
    list_my_tournament_results: { access: "account", effect: "read" },
    declare_tournament_result: { access: "account", effect: "create" },

    // Tournois
    list_tournaments: { access: "account", effect: "read" },
    get_tournament: { access: "account", effect: "read" },
    get_my_tournament_status: { access: "account", effect: "read" },
    create_tournament: { access: "account", effect: "create" },
    update_tournament: { access: "account", effect: "update" },
    add_tournament_player: { access: "account", effect: "create" },
    get_tournament_round: { access: "account", effect: "read" },
    report_tournament_match_result: { access: "account", effect: "update" },
    start_next_round: { access: "account", effect: "create" },
    update_tournament_player: { access: "account", effect: "update" },
    control_tournament_timer: { access: "account", effect: "update" },
    send_tournament_announcement: { access: "account", effect: "create" },

    // Méta des decks (page /games/[jeu]/meta) : réservée aux abonnés Joutes
    // Expert, vérifiés par l'outil lui-même (`lib/meta/access.ts`).
    get_meta_overview: { access: "account", effect: "read" },
    get_meta_cards: { access: "account", effect: "read" },
    get_meta_staples: { access: "account", effect: "read" },
    get_meta_winrates: { access: "account", effect: "read" },
    list_meta_tournaments: { access: "account", effect: "read" },
    get_meta_tournament: { access: "account", effect: "read" },
    get_meta_deck: { access: "account", effect: "read" },
    // Lit des liens Piltover Archive ou des decks du locator : hors de Joutes.
    import_meta_decks: { access: "account", effect: "create", openWorld: true },

    // Decks de l'utilisateur, et l'éditeur de deck intégré au client
    list_my_decks: { access: "account", effect: "read" },
    get_deck: { access: "account", effect: "read" },
    create_deck: { access: "account", effect: "create" },
    update_deck_cards: { access: "account", effect: "update", idempotent: false },
    open_deck_editor: { access: "account", effect: "read" },
    // Réservés à la vue de l'éditeur (`visibility: ["app"]`) : le modèle ne les voit pas.
    deck_editor_search_cards: { access: "account", effect: "read" },
    deck_editor_save: { access: "account", effect: "update" },

    // Actualités
    // Contributions au catalogue
    contribute_product_create: { access: "account", effect: "create" },
    contribute_product_edit: { access: "account", effect: "create" },
    contribute_card_edit: { access: "account", effect: "create" },
    contribute_card_translation: { access: "account", effect: "create" },
    list_my_contributions: { access: "account", effect: "read" },
    my_contributor_standing: { access: "account", effect: "read" },
    list_contributions_to_review: { access: "account", effect: "read" },
    review_contribution: { access: "account", effect: "update", idempotent: false },

    list_news: { access: "public", effect: "read" },
    get_news: { access: "public", effect: "read" },
    create_news: { access: "account", effect: "create" },
    update_news: { access: "account", effect: "update" },

    // Administration (tools-admin-*.ts) : invisibles hors des comptes admin.
    // Catalogue : jeux, produits, cartes
    admin_create_game: { access: "admin", effect: "create" },
    admin_update_game: { access: "admin", effect: "update" },
    admin_set_game_image: { access: "admin", effect: "update" },
    admin_list_products: { access: "admin", effect: "read" },
    admin_create_product: { access: "admin", effect: "create" },
    admin_update_product: { access: "admin", effect: "update" },
    admin_delete_product: { access: "admin", effect: "delete" },
    admin_create_card: { access: "admin", effect: "create" },
    admin_update_card: { access: "admin", effect: "update" },
    admin_add_card_printing: { access: "admin", effect: "update" },
    admin_reindex_cards: { access: "admin", effect: "update" },
    // Modération
    admin_get_inbox: { access: "admin", effect: "read" },
    admin_list_reports: { access: "admin", effect: "read" },
    admin_resolve_report: { access: "admin", effect: "delete", idempotent: false },
    admin_list_contributions: { access: "admin", effect: "read" },
    // Communauté
    admin_search_users: { access: "admin", effect: "read" },
    admin_create_lair: { access: "admin", effect: "create" },
    admin_update_lair: { access: "admin", effect: "update" },
    // Va lire les agendas des boutiques : hors de Joutes.
    admin_refresh_lair_events: { access: "admin", effect: "update", openWorld: true },
    admin_set_tournament_defaults: { access: "admin", effect: "update" },
    admin_create_achievement: { access: "admin", effect: "create" },
    admin_update_achievement: { access: "admin", effect: "update" },
    admin_delete_achievement: { access: "admin", effect: "delete" },
    admin_list_achievements: { access: "admin", effect: "read" },
    admin_grant_achievement: { access: "admin", effect: "update" },
    admin_revoke_achievement: { access: "admin", effect: "delete" },
    admin_save_card_translation: { access: "admin", effect: "update" },
    admin_update_glossary: { access: "admin", effect: "update" },
    admin_list_daily_questions: { access: "admin", effect: "read" },
    admin_get_daily_question: { access: "admin", effect: "read" },
    admin_create_daily_question: { access: "admin", effect: "create" },
    admin_update_daily_question: { access: "admin", effect: "update" },
    admin_convert_ruling: { access: "admin", effect: "create" },
    admin_translate_daily_question: { access: "admin", effect: "update" },
} as const satisfies Record<string, ToolPolicy>;

export type JoutesToolName = keyof typeof TOOL_POLICIES;

/**
 * Les outils qu'un appel anonyme ne peut pas atteindre, et pour lesquels
 * `route.ts` répond 401 avec le chemin de la connexion. Pas les outils
 * `admin` : un appel anonyme ne les trouve pas (« outil inconnu »), et lui
 * répondre « connectez-vous » trahirait qu'ils existent.
 */
export function requiresAccount(toolName: string): boolean {
    const policy = (TOOL_POLICIES as Record<string, ToolPolicy>)[toolName];
    return policy?.access === "account";
}

/** Les noms des outils réservés aux administrateurs. */
export function isAdminTool(toolName: string): boolean {
    const policy = (TOOL_POLICIES as Record<string, ToolPolicy>)[toolName];
    return policy?.access === "admin";
}

/**
 * Les annotations du protocole. `destructiveHint` et `idempotentHint` ne
 * valent que pour un outil qui écrit : sur un outil en lecture seule, la
 * spécification dit de les ignorer, on ne les émet donc pas.
 */
export function toolAnnotations(policy: ToolPolicy): ToolAnnotations {
    const openWorldHint = policy.openWorld ?? false;
    if (policy.effect === "read") {
        return { readOnlyHint: true, openWorldHint };
    }
    return {
        readOnlyHint: false,
        destructiveHint: policy.effect === "update" || policy.effect === "delete",
        idempotentHint: policy.idempotent ?? policy.effect === "update",
        openWorldHint,
    };
}

/**
 * `securitySchemes`, la convention que lisent les clients pour savoir s'ils
 * doivent connecter l'utilisateur avant d'appeler l'outil : `noauth` seul,
 * `oauth2` seul, ou les deux quand la connexion est facultative. La clé API
 * se présente comme un jeton OAuth, en `Authorization: Bearer`.
 */
export function toolSecuritySchemes(access: ToolAccess) {
    switch (access) {
        case "public":
            return [{ type: "noauth" }];
        case "optional":
            return [{ type: "noauth" }, { type: "oauth2" }];
        case "account":
        case "admin":
            return [{ type: "oauth2" }];
    }
}

const ACCESS_NOTE: Record<ToolAccess, string | null> = {
    public: null,
    optional: "Connexion facultative : connecté, l'outil tient compte du compte de l'utilisateur.",
    account: "Nécessite un compte Joutes connecté.",
    admin: "Réservé aux administrateurs de Joutes.",
};

export type ToolResult = CallToolResult;

export const AUTH_REQUIRED: ToolResult = {
    content: [{ type: "text", text: "Authentification requise pour utiliser cet outil." }],
    isError: true,
};

export const ADMIN_REQUIRED: ToolResult = {
    content: [{ type: "text", text: "Outil réservé aux administrateurs de Joutes." }],
    isError: true,
};

export function userIdFrom(ctx: ServerContext): string | undefined {
    return ctx.http?.authInfo?.extra?.userId as string | undefined;
}

/**
 * Enregistre un outil avec ce que dit sa politique : annotations, schémas de
 * sécurité, mention de la connexion dans la description, refus de l'appel
 * anonyme pour un outil `account`, et de tout compte non administrateur pour
 * un outil `admin`.
 */
export function registerJoutesTool<Shape extends z.ZodRawShape>(
    server: McpServer,
    name: JoutesToolName,
    config: {
        title: string;
        description: string;
        inputSchema: Shape;
        /**
         * Vue MCP App à afficher sous l'appel, pour les clients qui en
         * affichent (`ui://…`, enregistrée avec `registerAppResource`).
         * L'outil renvoie alors ses données en `structuredContent`, et garde
         * son texte pour le modèle et les clients sans vue.
         */
        view?: string;
        /**
         * Qui peut appeler l'outil (extension MCP Apps) : `model` pour
         * l'assistant, `app` pour la vue. Défaut : les deux. Un outil `["app"]`
         * n'est jamais proposé au modèle : la vue seule l'appelle, par
         * `callServerTool`, sans demande d'accord de l'utilisateur.
         */
        visibility?: ("model" | "app")[];
        /**
         * L'outil ouvre sa vue depuis le point d'entrée du client (page
         * Artifacts de Claude), sans question posée à l'assistant. Ses
         * arguments doivent alors être tous facultatifs.
         */
        entrypoint?: boolean;
    },
    handler: (args: z.output<z.ZodObject<Shape>>, ctx: ServerContext) => Promise<ToolResult>,
): void {
    const policy: ToolPolicy = TOOL_POLICIES[name];
    const note = ACCESS_NOTE[policy.access];

    server.registerTool(name, {
        title: config.title,
        description: note ? `${config.description}\n\n${note}` : config.description,
        inputSchema: z.object(config.inputSchema),
        annotations: { title: config.title, ...toolAnnotations(policy) },
        _meta: {
            securitySchemes: toolSecuritySchemes(policy.access),
            // La clé à plat est celle des premiers clients MCP Apps, que
            // `registerAppTool` de l'extension renseigne aussi.
            ...(config.view && { [RESOURCE_URI_META_KEY]: config.view }),
            ...((config.view || config.visibility) && {
                ui: {
                    ...(config.view && { resourceUri: config.view }),
                    ...(config.visibility && { visibility: config.visibility }),
                },
            }),
            // Convention des points d'entrée, lue par Claude comme par ChatGPT.
            ...(config.entrypoint && { "openai/ui": { entrypoints: [{ type: "global" }] } }),
        },
    }, async (args, ctx) => {
        if (policy.access === "account" && !userIdFrom(ctx)) return AUTH_REQUIRED;
        if (policy.access === "admin") {
            const userId = userIdFrom(ctx);
            if (!userId) return AUTH_REQUIRED;
            if (!(await isAdminUserId(userId))) return ADMIN_REQUIRED;
        }
        return handler(args as z.output<z.ZodObject<Shape>>, ctx);
    });
}
