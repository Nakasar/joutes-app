/**
 * Prêts et emprunts d'exemplaires — cartes et produits, mêmes règles.
 *
 * Un prêt désigne **un exemplaire physique** (`collection-cards` ou
 * `collection-products`), jamais une carte ou un produit du catalogue : on prête
 * « ce livre-là », pas « Au Coeur de l'Inconnu ».
 *
 * Le champ `borrowedBy` de l'exemplaire reste écrit pendant le prêt (le nom de
 * l'emprunteur) : c'est lui que lisent les badges, les échanges et les anciens
 * écrans. Le prêt, lui, porte ce que ce texte ne savait pas dire : qui sur
 * Joutes, depuis quand, jusqu'à quand, et l'historique une fois rendu.
 */

export type LoanItemType = "card" | "product";

export type LoanOwnerType = "user" | "playGroup";

export type Loan = {
  id: string;
  ownerType: LoanOwnerType;
  ownerId: string;
  /** Nom du propriétaire tel qu'on l'affiche à l'emprunteur. */
  ownerName?: string;
  itemType: LoanItemType;
  /** L'exemplaire prêté. */
  entryId: string;
  /** Identifiant au catalogue : `cardId` d'une carte, `productId` d'un produit. */
  itemId: string;
  gameId: string;
  gameSlug?: string;
  name: string;
  image?: string;
  /** Ce qui distingue l'exemplaire : « Papier · Très bon état », « OGN-202 · Foil »… */
  detail?: string;
  /** Emprunteur inscrit sur Joutes ; absent pour un nom libre. */
  borrowerUserId?: string;
  borrowerName: string;
  lentAt: string;
  /** Retour prévu, `YYYY-MM-DD` ; absent = sans date. */
  dueAt?: string;
  returnedAt?: string;
  note?: string;
  /** Rappeler la veille du retour prévu, au propriétaire et à l'emprunteur. */
  remind: boolean;
  /**
   * Prêt d'avant ce module : l'exemplaire portait un `borrowedBy` sans prêt
   * enregistré. Ni date ni historique — mais il se rend comme les autres.
   */
  legacy?: boolean;
  createdAt: string;
};

export type LoanRequestStatus = "pending" | "accepted" | "declined" | "cancelled";

/**
 * Demande d'emprunt : un ami ou un membre d'un groupe commun demande une carte
 * ou un produit à quelqu'un qui en possède. C'est le propriétaire qui choisit
 * l'exemplaire en acceptant.
 */
export type LoanRequest = {
  id: string;
  requesterId: string;
  requesterName?: string;
  ownerId: string;
  ownerName?: string;
  itemType: LoanItemType;
  itemId: string;
  gameId: string;
  gameSlug?: string;
  name: string;
  image?: string;
  /** Jusqu'à quand, `YYYY-MM-DD`. */
  wantedUntil?: string;
  message?: string;
  status: LoanRequestStatus;
  loanId?: string;
  createdAt: string;
  resolvedAt?: string;
};

export type LoansOverview = {
  /** Ce que je prête (ou mes groupes, si je suis membre), en cours. */
  lent: Loan[];
  /** Ce qu'on m'a prêté, en cours. */
  borrowed: Loan[];
  /** Demandes reçues, en attente. */
  incoming: LoanRequest[];
  /** Mes demandes en attente. */
  outgoing: LoanRequest[];
  /** Les prêts rendus, les plus récents d'abord. */
  history: Loan[];
};

/** Un propriétaire dans « Chez mes amis et mes groupes » (`lib/db/social-ownership.ts`). */
export type SocialOwner = {
  kind: "user" | "playGroup";
  id: string;
  name: string;
  avatar?: string;
  /** Pour un joueur : ami, ou seulement membre d'un groupe commun. */
  relation?: "friend" | "member";
  /** Groupes partagés avec ce joueur, ou rien pour une collection de groupe. */
  groups?: string[];
  copies: number;
  /** Exemplaires ni prêtés, ni en vente, ni PDF : ce qu'on peut demander. */
  available: number;
  /** Le premier prêt en cours, pour « Prêté à Tom ». */
  lentTo?: string;
  /** L'annonce la moins chère, s'il en a une. */
  forSale?: { sellListId: string; price?: number; currency?: string };
  /**
   * Ce qu'on lui demanderait : le produit qu'il a vraiment, qui peut être une
   * autre langue du titre (souhait « VF ou VO »). Celui d'un exemplaire
   * disponible d'abord.
   */
  itemId?: string;
  /** Langues possédées (produits) : `FR`, `EN`. */
  languages?: string[];
  /** Le joueur qui regarde a déjà une demande en attente auprès de lui. */
  requested?: boolean;
};
