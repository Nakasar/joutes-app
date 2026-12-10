import type { CardOrientation } from "@/lib/types/card";

export type WishlistVisibility = "private" | "unlisted" | "public";

export type WishlistOwnerType = "user" | "playGroup";

export type Wishlist = {
  id: string;
  name: string;
  description?: string;
  ownerType: WishlistOwnerType;
  ownerId: string;
  visibility: WishlistVisibility;
  /**
   * La liste que vise l'ajout rapide, et la seule qui reste modifiable quand le
   * propriétaire n'a pas la gestion avancée. Exactement une par propriétaire —
   * un index unique partiel le garantit.
   */
  isDefault: boolean;
  itemsCount: number;
  createdAt: Date;
  updatedAt: Date;
};

/** Une liste mêle cartes et produits (livres de JDR, boîtes…). */
export type WishlistItemType = "card" | "product";

export type WishlistItem = {
  id: string;
  wishlistId: string;
  /** Absent sur les souhaits d'avant les produits : ce sont des cartes. */
  itemType?: WishlistItemType;
  /** Vide pour un produit. */
  cardId: string;
  /** Produit souhaité (identifiant au catalogue du jeu). */
  productId?: string;
  /** Langue du produit choisi (`FR`, `EN`). */
  language?: string;
  /** Le titre suffit, VF ou VO : tout produit du même `work` comble le souhait. */
  anyLanguage?: boolean;
  gameId: string;
  gameName?: string;
  gameSlug?: string;
  name: string;
  setCode: string;
  collectorNumber: string;
  image: string;
  type?: string;
  /** Sens d'impression de la carte, relu du catalogue à l'affichage. */
  orientation?: CardOrientation;
  /** Variante d'impression souhaitée ; absente = version de base de la carte. */
  printingId?: string;
  printingName?: string;
  foil?: boolean;
  quantity: number;
  note?: string;
  /** Which member added this item — mainly meaningful for play-group wishlists. */
  addedByUserId?: string;
  createdAt: Date;
  /** How many copies of this card (or product) the *viewing* user personally owns — only computed when the viewer is logged in. */
  ownedQuantity?: number;
  /** Chez les amis et groupes du visiteur : propriétaires, et combien pourraient prêter. */
  circle?: { owners: number; available: number };
};
