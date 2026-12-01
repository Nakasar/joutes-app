import type { IndexDefinition } from "./ensure";

/**
 * Comptes, sessions, réseau social, notifications et groupes de jeu.
 *
 * Plusieurs collections posent déjà leurs index au chargement de leur module
 * (`trades`, `subscriptions`, `reports`, `wishlists`, `settings`…) : ils ne
 * sont pas repris ici.
 */
export const USER_INDEXES: IndexDefinition[] = [
  // better-auth, avec l'adaptateur MongoDB, ne crée aucun index. Les sessions
  // sont en base : chaque `getSession` cherche son jeton dans `session`.
  {
    collection: "session",
    keys: { token: 1 },
    why: "La session de chaque requête authentifiée",
  },
  {
    collection: "session",
    keys: { userId: 1 },
    why: "Les sessions d'une personne (liste, révocation)",
  },
  {
    collection: "account",
    keys: { providerId: 1, accountId: 1 },
    why: "Le compte lié derrière chaque interaction Discord, le retour OAuth, Patreon",
  },
  {
    collection: "account",
    keys: { userId: 1, providerId: 1 },
    why: "Les comptes liés d'une personne, et l'envoi Discord à plusieurs",
  },
  {
    collection: "verification",
    keys: { identifier: 1 },
    why: "La vérification d'un code de connexion par e-mail",
  },
  {
    collection: "rateLimit",
    keys: { key: 1 },
    why: "Le compteur de débit de better-auth (adresse IP + route), lu à chaque appel de /api/auth",
  },
  {
    collection: "passkey",
    keys: { userId: 1 },
    why: "Les clés d'accès d'une personne",
  },

  {
    collection: "user",
    keys: { email: 1 },
    why: "Connexion par e-mail et invitations",
  },
  {
    collection: "user",
    keys: { displayName: 1, discriminator: 1 },
    options: { collation: { locale: "en", strength: 2 }, name: "displayName_1_discriminator_1_en_2" },
    why: "Le profil d'une personne par son tag (pseudo#0000), insensible à la casse",
  },
  {
    collection: "user",
    keys: { friendCode: 1 },
    options: { unique: true, sparse: true },
    why: "Le code ami (QR) ; l'unicité garantit qu'un code ne désigne qu'une personne",
  },
  {
    collection: "user",
    keys: { lairs: 1 },
    why: "Les abonnés d'un lieu, destinataires de ses notifications",
  },
  {
    collection: "user",
    keys: { isPublicProfile: 1, createdAt: -1 },
    why: "Le registre des profils, trié par ancienneté",
  },
  {
    collection: "user",
    keys: { isPublicProfile: 1, displayName: 1 },
    why: "Le registre des profils, trié par nom",
  },
  {
    collection: "user",
    keys: { isPublicProfile: 1, games: 1 },
    why: "Le registre des profils filtré par jeu",
  },
  {
    collection: "user",
    keys: { isPublicProfile: 1, "showcase.showCity": 1, "location.city": 1 },
    why: "Le registre des profils filtré par ville",
  },
  {
    collection: "user",
    keys: { createdAt: -1 },
    why: "L'accueil de l'administration : les inscriptions des 30 derniers jours, tous profils confondus",
  },

  {
    collection: "userFollowers",
    keys: { userId: 1, followerId: 1 },
    options: { unique: true },
    why: "On ne suit une personne qu'une fois ; sert le décompte des abonnés",
  },
  {
    collection: "userFollowers",
    keys: { followerId: 1 },
    why: "Les personnes que je suis",
  },
  {
    collection: "userContents",
    keys: { authorId: 1, publishedAt: -1 },
    why: "Les publications d'une personne",
  },
  {
    collection: "userContents",
    keys: { visibility: 1, authorId: 1, publishedAt: -1 },
    why: "Les publications publiques d'une liste d'auteurs (vitrine d'un groupe)",
  },
  {
    collection: "userContents",
    keys: { visibility: 1, publishedAt: -1 },
    why: "Le fil de l'accueil, tous jeux confondus",
  },
  {
    collection: "userContents",
    keys: { visibility: 1, gameId: 1, publishedAt: -1 },
    why: "Le fil de l'accueil, sur un jeu",
  },
  {
    collection: "friendRequests",
    keys: { pairKey: 1 },
    options: { unique: true, partialFilterExpression: { status: "pending" } },
    why: "Une seule demande en attente par paire ; `createFriendRequest` compte sur l'erreur de doublon",
  },
  {
    collection: "friendRequests",
    keys: { recipientId: 1, status: 1, createdAt: -1 },
    why: "Les demandes d'ami reçues",
  },
  {
    collection: "friendRequests",
    keys: { id: 1 },
    why: "Accepter ou refuser une demande",
  },
  {
    collection: "user-achievements",
    keys: { userId: 1, achievementId: 1 },
    why: "Les badges lus à chaque session, et le déblocage d'un succès",
  },
  {
    collection: "user-achievements",
    keys: { achievementId: 1 },
    why: "Le retrait d'un succès supprimé",
  },
  {
    collection: "user-achievements",
    keys: { userId: 1, achievementId: 1, rank: 1, scope: 1 },
    // Unique : deux évaluations qui se croisent ne doivent pas écrire deux fois
    // le même rang. Un déblocage d'avant la refonte (sans rang ni périmètre)
    // compte comme rang et périmètre nuls : un seul par compte et par succès.
    options: { unique: true },
    why: "Le moteur des succès : un déblocage par rang et par périmètre, sans doublon à l'écriture",
  },
  {
    collection: "user-achievements",
    keys: { userId: 1, seenAt: 1 },
    why: "Les déblocages pas encore annoncés, lus à chaque changement de page",
  },
  {
    collection: "user-achievement-progress",
    keys: { userId: 1, metric: 1, scope: 1 },
    options: { unique: true },
    why: "La progression d'un joueur vers ses succès, une ligne par mesure et par périmètre",
  },
  {
    collection: "achievements",
    keys: { key: 1 },
    options: { unique: true, sparse: true },
    why: "Un succès par clé : le moteur et la migration les retrouvent ainsi",
  },
  {
    collection: "achievements",
    keys: { mode: 1, metric: 1 },
    why: "Les succès automatiques d'une mesure, lus après chaque action",
  },
  {
    collection: "api_keys",
    keys: { key: 1 },
    why: "L'authentification de chaque appel d'API et MCP par clé",
  },
  {
    collection: "api_keys",
    keys: { userId: 1, createdAt: -1 },
    why: "Les clés d'une personne",
  },

  {
    collection: "notifications",
    keys: { id: 1 },
    why: "Lire, masquer ou supprimer une notification",
  },
  {
    collection: "push_devices",
    keys: { token: 1 },
    options: { unique: true },
    why: "Un appareil par jeton de push",
  },
  {
    collection: "push_devices",
    keys: { userId: 1, state: 1 },
    why: "Les appareils actifs d'une personne, à qui envoyer",
  },
  {
    collection: "push_devices",
    keys: { installationId: 1, userId: 1 },
    why: "La réattribution d'un appareil qui change de compte",
  },
  {
    collection: "push_jobs",
    keys: { notificationId: 1 },
    why: "L'upsert qui met une notification en file d'envoi",
  },
  {
    collection: "push_jobs",
    keys: { state: 1, createdAt: 1 },
    why: "Le cron qui prend le plus ancien envoi en attente",
  },

  {
    collection: "playGroups",
    keys: { id: 1 },
    why: "Toute lecture ou action sur un groupe de jeu",
  },
  {
    collection: "playGroups",
    keys: { visibility: 1, updatedAt: -1 },
    why: "Le rôle d'armes : branche « visible »",
  },
  {
    collection: "playGroups",
    keys: { createdAt: -1 },
    why: "Le centre des contributions de l'administration : les groupes, du plus récent au plus ancien",
  },
  {
    collection: "playGroups",
    keys: { "members.userId": 1, updatedAt: -1 },
    why: "Le rôle d'armes : branche « j'en suis membre », et mes groupes",
  },
  {
    collection: "playGroupFollowers",
    keys: { playGroupId: 1, userId: 1 },
    options: { unique: true },
    why: "On ne suit un groupe qu'une fois",
  },
  {
    collection: "playGroupFollowers",
    keys: { userId: 1 },
    why: "Les groupes que je suis",
  },
  {
    collection: "playGroupInvitations",
    keys: { id: 1 },
    why: "Accepter, refuser ou annuler une invitation",
  },
  {
    collection: "playGroupInvitations",
    keys: { invitedUserId: 1, status: 1, createdAt: -1 },
    why: "Les invitations reçues",
  },
  {
    collection: "playGroupInvitations",
    keys: { playGroupId: 1, status: 1, createdAt: -1 },
    why: "Les invitations en attente d'un groupe",
  },
  {
    collection: "playGroupSessions",
    keys: { playGroupId: 1, status: 1, startsAt: 1 },
    why: "Les séances d'un groupe, à venir ou passées",
  },
  {
    collection: "playGroupSessions",
    keys: { id: 1 },
    options: { unique: true },
    why: "Une séance par identifiant",
  },
  {
    // Collection neuve : l'unicité peut être posée d'emblée, et l'ajout s'y
    // appuie (un upsert par deck, qui ne doit jamais dédoubler un partage).
    collection: "playGroupDecks",
    keys: { playGroupId: 1, deckId: 1 },
    options: { unique: true },
    why: "La bibliothèque de decks d'un groupe, et un deck n'y entre qu'une fois",
  },
  {
    collection: "playGroupDecks",
    keys: { deckId: 1 },
    why: "Les groupes où un deck est partagé : ouvrir un deck privé à un membre, nettoyer à la suppression",
  },
  {
    collection: "deckComments",
    keys: { deckId: 1, space: 1, createdAt: 1 },
    why: "Le fil de commentaires d'un deck dans un espace (groupe ou personnel)",
  },
  {
    collection: "deckComments",
    keys: { space: 1, createdAt: -1 },
    why: "Les derniers commentaires et les non lus d'un groupe, tous decks confondus",
  },
  {
    collection: "deckComments",
    keys: { id: 1 },
    why: "Modifier, résoudre ou supprimer un commentaire",
  },
  {
    // Collection neuve : l'upsert du passage d'un lecteur s'appuie sur l'unicité.
    collection: "deckCommentReads",
    keys: { userId: 1, space: 1, deckId: 1 },
    options: { unique: true },
    why: "Le dernier passage d'un lecteur sur un fil, pour les pastilles « nouveaux »",
  },
  {
    collection: "tournamentResults",
    keys: { userId: 1, sourceRef: 1 },
    options: { unique: true },
    why: "Un résultat par joueur et par tournoi ; la réécriture d'un tournoi Joutes s'y appuie",
  },
  {
    collection: "tournamentResults",
    keys: { userId: 1, date: -1 },
    why: "La timeline d'un groupe : les résultats de ses membres, du plus récent au plus ancien",
  },
  {
    collection: "tournamentResults",
    keys: { userId: 1, createdAt: -1 },
    why: "L'email hebdomadaire : les résultats déclarés par les amis depuis le dernier envoi",
  },
  {
    // Un joueur du locator ne peut être reconnu que par un seul compte.
    collection: "tournamentResults",
    keys: { sourceRef: 1 },
    options: { unique: true, partialFilterExpression: { source: "locator" } },
    why: "« C'est moi » : une inscription du locator, un seul compte",
  },
  {
    collection: "tournamentResults",
    keys: { tournamentRef: 1, userId: 1 },
    options: { unique: true, partialFilterExpression: { tournamentRef: { $exists: true } } },
    why: "Les joueurs d'un tournoi : sa réécriture, et pas deux résultats d'un joueur au même tournoi",
  },
  {
    collection: "tournamentResults",
    keys: { deckId: 1, date: -1 },
    options: { sparse: true },
    why: "Les résultats d'un deck : sa fiche et sa carte dans la bibliothèque",
  },
  {
    collection: "tournamentResults",
    keys: { id: 1 },
    options: { unique: true },
    why: "Modifier ou supprimer un résultat",
  },

  {
    collection: "stream_links",
    keys: { userId: 1, platform: 1 },
    options: { unique: true },
    why: "Une liaison par compte et par plateforme ; sert aussi l'écran de compte",
  },
  {
    collection: "stream_links",
    keys: { platform: 1, channelId: 1 },
    options: { unique: true },
    why: "Le chemin des webhooks, qui n'apprennent qu'une plateforme et une chaîne",
  },
  {
    collection: "stream_links",
    keys: { "subscription.expiresAt": 1 },
    why: "Le renouvellement des baux WebSub, qui ne veut que les échéances proches",
  },
  {
    collection: "game_streams",
    keys: { gameId: 1, platform: 1 },
    options: { unique: true },
    why: "Un jeu ne suit qu'une chaîne par plateforme ; c'est aussi la clé de l'upsert du cron",
  },
  {
    collection: "game_streams",
    keys: { live: 1 },
    why: "Les vitrines ne veulent que ce qui diffuse, et le cas courant est qu'il n'y en ait aucun",
  },
  {
    collection: "game_social_posts",
    keys: { gameId: 1, platform: 1, externalId: 1 },
    options: { unique: true },
    why: "Une publication n'existe qu'une fois par jeu ; c'est la clé de l'upsert de la collecte",
  },
  {
    collection: "game_social_posts",
    keys: { gameId: 1, hiddenAt: 1, publishedAt: -1 },
    why: "La lecture des vitrines et le tri de la purge, qui posent la même question",
  },
  // Tables de jeu en ligne (`lib/db/game-tables.ts`).
  {
    collection: "gameTables",
    keys: { id: 1 },
    // Unique dès la création : la collection naît avec cet index.
    options: { unique: true },
    why: "Une table par son code : salle d'attente, lancement, résultat",
  },
  {
    collection: "gameTables",
    keys: { hostId: 1, status: 1 },
    why: "Fermer les tables en attente d'un hôte quand il en ouvre une autre",
  },
  {
    collection: "gameTables",
    keys: { purgeAt: 1 },
    options: { expireAfterSeconds: 0 },
    why: "Effacer les tables annulées une semaine après",
  },
  {
    collection: "gameTables",
    keys: { memberIds: 1, createdAt: -1 },
    why: "Mes tables, les plus récentes d'abord (page Jouer)",
  },
  // Évènements de limité en ligne (`lib/db/limited-events.ts`).
  {
    collection: "limitedEvents",
    keys: { id: 1 },
    options: { unique: true },
    why: "Un scellé ou un draft par son code : salle d'attente, lancement",
  },
  {
    collection: "limitedEvents",
    keys: { hostId: 1, status: 1 },
    why: "Fermer les évènements en attente d'un hôte quand il en ouvre un autre",
  },
  {
    collection: "limitedEvents",
    keys: { purgeAt: 1 },
    options: { expireAfterSeconds: 0 },
    why: "Effacer les évènements une semaine après leur création, un mois après leur lancement",
  },
  {
    collection: "limitedEvents",
    keys: { memberIds: 1, createdAt: -1 },
    why: "Mes scellés et drafts, les plus récents d'abord (page Jouer)",
  },
  // Simulations de decks (`lib/db/deck-simulations.ts`).
  {
    collection: "deckSimulations",
    keys: { userId: 1, gameId: 1, updatedAt: -1 },
    why: "Mes simulations d'un jeu, les plus récentes d'abord (page Simuler)",
  },
];
