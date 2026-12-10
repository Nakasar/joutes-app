import type { CardOrientation } from "@/lib/types/card";

export type SellListOwnerType = "user" | "playGroup";

export type SellListCondition = "Damaged" | "Played" | "Good" | "Near Mint" | "Mint";
export type SellListLanguage = "FR" | "EN" | "ZH" | "IT" | "JA" | "KO";
export type SellListCurrency = "EUR" | "USD" | "GBP" | "JPY" | "CNY";

export type SellList = {
  id: string;
  ownerType: SellListOwnerType;
  ownerId: string;
  description?: string;
  itemsCount: number;
  createdAt: Date;
  updatedAt: Date;
};

export type SellListItem = {
  id: string;
  sellListId: string;
  collectionEntryId: string;
  /** Carte (défaut, absent sur les annonces d'avant les produits) ou produit. */
  itemType?: "card" | "product";
  /** Vide pour un produit. */
  cardId: string;
  /** Produit du catalogue, pour une annonce de produit. */
  productId?: string;
  /** Livre de jeu de rôle : format et état de l'exemplaire (`lib/constants/book-copies.ts`). */
  format?: string;
  bookCondition?: string;
  sealed?: boolean;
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
  foil?: boolean;
  /** Variante d'impression de l'exemplaire mis en vente. */
  printingId?: string;
  printingName?: string;
  language?: SellListLanguage;
  condition?: SellListCondition;
  grade?: number;
  /** Optional: a seller can list a card for sale without stating a price. */
  price?: number;
  currency?: SellListCurrency;
  note?: string;
  /** Which member listed this item — mainly meaningful for play-group sell lists. */
  addedByUserId?: string;
  createdAt: Date;
  updatedAt: Date;
};
