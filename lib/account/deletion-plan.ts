/**
 * Ce que devient chaque collection quand un compte est supprimé.
 *
 * La règle tient en une phrase : **les données de la personne sont effacées, ce
 * qu'elle a partagé avec d'autres reste, sans son nom**. Un tournoi garde ses
 * matchs et son classement, une discussion garde ses réponses ; leur auteur y
 * devient « Compte supprimé ».
 *
 * Pour cela, le document `user` n'est pas supprimé : il est vidé et ne porte
 * plus qu'un nom neutre (`lib/account/delete-account.ts`). Tout ce qui se
 * rattache à un compte par son identifiant affiche alors ce nom, sans qu'il
 * faille réécrire chaque référence.
 *
 * Toute nouvelle collection doit être rangée ici : `deletion-plan.test.ts`
 * échoue sinon. C'est voulu, une collection oubliée est une donnée personnelle
 * qui survit à son propriétaire.
 */

/** Supprimées d'un bloc : `field` désigne le compte. Plusieurs champs : l'un ou l'autre. */
export const DELETED_COLLECTIONS: Record<string, readonly string[]> = {
  // Lettre morte sans le compte : clés, accords et appareils.
  account: ["userId"],
  passkey: ["userId"],
  oauthAccessToken: ["userId"],
  oauthRefreshToken: ["userId"],
  oauthConsent: ["userId"],
  api_keys: ["userId"],
  push_devices: ["userId"],
  session: ["userId"],

  // Ce qui lui est adressé, et ses liens avec les autres.
  notifications: ["userId"],
  friendRequests: ["requesterId", "recipientId"],
  userFollowers: ["userId", "followerId"],
  playGroupFollowers: ["userId"],
  playGroupInvitations: ["invitedUserId"],
  playGroupDecks: ["ownerId"],
  "campaign-invitations": ["invitedUserId"],
  contentSubscriptions: ["userId"],
  "library-collection-follows": ["userId"],
  "library-favorites": ["userId"],
  "library-downloads": ["userId"],
  "library-reviews": ["userId"],
  deckCommentReads: ["userId"],
  deckSimulations: ["userId"],
  stream_links: ["userId"],
  subscriptions: ["userId"],
  posters: ["userId"],

  // Sa collection et son suivi.
  "collection-cards": ["userId"],
  "collection-products": ["userId"],
  "collection-values": ["userId"],
  "product-tracking": ["userId"],
  boosters: ["userId"],
  "booster-cards": ["userId"],
  "loan-requests": ["ownerId", "requesterId"],

  // Ses scores et ses succès.
  "quiz-scores": ["userId"],
  dailyQuestionAnswers: ["userId"],
  dailyQuestionConfirmations: ["userId"],
  dailyQuestionContests: ["userId"],
  dailyQuizStreaks: ["userId"],
  "user-achievements": ["userId"],
  "user-achievement-progress": ["userId"],

  // Ce qu'elle a publié en son nom.
  userContents: ["authorId"],

  // Ce que d'autres ont noté sur elle.
  "event-player-notes": ["playerId"],
};

/** Traitées à la main, une par une, dans `delete-account.ts`. */
export const HANDLED_COLLECTIONS = [
  "user",
  "verification",
  "decks",
  "characters",
  "character-versions",
  "sheet-templates",
  "campaigns",
  "journal-notes",
  "cubes",
  "cube-packs",
  "cube-cards",
  "wishlists",
  "wishlist-items",
  "sellLists",
  "sellListItems",
  "collection-loans",
  "library-resources",
  "library-collections",
  "playGroups",
  "playGroupSessions",
  "lairs",
  "events",
  "event-tickets",
  "event-guest-participants",
  "gameTables",
  "limitedEvents",
  "tournament-players",
  "tournament-rounds",
  "tournament-notes",
  "tournament-activity",
] as const;

/**
 * Gardées : elles ne portent qu'un identifiant de compte, qui mène désormais à
 * « Compte supprimé », ou n'en portent pas.
 */
export const KEPT_COLLECTIONS: Record<string, string> = {
  // Résultats et parties partagés avec d'autres joueurs.
  matches: "résultat partagé avec les autres joueurs",
  gameMatches: "résultat partagé avec les autres joueurs",
  trades: "échange partagé avec l'autre partie",
  tournamentResults: "résultat de tournoi",
  "deck-checks": "contrôle d'arbitrage d'un tournoi",
  "league-participants": "classement de ligue",
  "league-participant-feats": "classement de ligue",
  "tournament-matches": "résultat de tournoi",
  "tournament-phases": "structure d'un tournoi",
  "tournament-announcements": "annonce de l'organisation",
  "tournament-penalties": "décision d'arbitrage",
  "tournament-feat-awards": "résultat de tournoi",
  "tournament-puzzle-results": "résultat de tournoi",
  "tournament-puzzle-seats": "placement d'un tournoi",
  "event-announcements": "annonce de l'organisation",
  "event-portal-settings": "réglage d'un évènement",
  leagues: "organisation d'une ligue partagée",
  tournaments: "organisation d'un tournoi partagé",
  // Contributions au savoir commun.
  deckComments: "réponse dans une discussion",
  contributionProposals: "historique du catalogue",
  contributionReviews: "historique du catalogue",
  contributorLog: "historique du catalogue",
  erratas: "savoir commun",
  policies: "savoir commun",
  "errata-votes": "vote compté",
  "policy-votes": "vote compté",
  "sheet-template-versions": "modèle utilisé par d'autres fiches",
  news: "publication de l'équipe",
  quizzes: "quiz joué par d'autres",
  dailyQuestions: "question jouée par d'autres",
  metaEvents: "tournoi de la méta",
  reports: "dossier de modération",
  // Sans donnée de compte.
  achievements: "catalogue",
  "card-glossaries": "catalogue",
  "card-price-imports": "catalogue",
  "card-prices": "catalogue",
  cards: "catalogue",
  products: "catalogue",
  games: "catalogue",
  "game-exports": "fichier public",
  "game-export-locks": "technique",
  game_social_posts: "publication d'un éditeur",
  game_streams: "direct public",
  dailyQuizDays: "catalogue",
  "discord-boards": "réglage d'un serveur Discord",
  push_jobs: "file technique",
  "alert-incidents": "compteur technique, sans donnée de compte",
  subscription_events: "journal effacé au bout de 90 jours",
  settings: "réglage du site",
  rateLimit: "compteur technique",
  rateLimits: "compteur technique",
};

/** Le nom qui reste là où le compte apparaissait. */
export const DELETED_ACCOUNT_NAME = "Compte supprimé";

/** Une adresse qui ne reçoit rien et ne peut pas servir à se reconnecter. */
export function deletedAccountEmail(userId: string): string {
  return `${userId}@compte-supprime.invalid`;
}

/** À qui revient un groupe quand son propriétaire part : un administrateur, sinon le plus ancien membre. */
export function pickSuccessor<T extends { userId: string; role?: string; joinedAt: string | Date }>(
  members: readonly T[],
  leavingId: string,
): string | null {
  const others = members.filter((member) => member.userId !== leavingId);
  const admins = others.filter((member) => member.role === "admin");
  const candidates = admins.length > 0 ? admins : others;
  const oldest = [...candidates].sort((a, b) => new Date(a.joinedAt).getTime() - new Date(b.joinedAt).getTime())[0];
  return oldest?.userId ?? null;
}

/**
 * L'arbitre à qui confier un tournoi que son seul organisateur quitte, ou
 * `null` s'il reste un organisateur ou s'il n'y a pas d'arbitre.
 */
export function pickOrganizer(
  tournament: { createdBy?: string; organizerIds?: readonly string[]; judgeIds?: readonly string[] },
  leavingId: string,
): string | null {
  const organizers = [tournament.createdBy, ...(tournament.organizerIds ?? [])];
  if (organizers.some((id) => id && id !== leavingId)) return null;
  return tournament.judgeIds?.find((id) => id !== leavingId) ?? null;
}
