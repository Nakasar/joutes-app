import type { IndexDefinition } from "./ensure";

/** Ce qui n'appartient à aucun domaine du jeu : les garde-fous de la plateforme. */
export const PLATFORM_INDEXES: IndexDefinition[] = [
  {
    collection: "rateLimits",
    keys: { expiresAt: 1 },
    options: { expireAfterSeconds: 0 },
    why: "Efface seuls les compteurs de limite de débit périmés (`lib/net/rate-limit.ts`)",
  },
  {
    collection: "oauthTrustedIssuers",
    keys: { issuer: 1 },
    options: { unique: true },
    why: "L'émetteur d'une assertion ID-JAG, cherché à chaque auto-connect (`lib/oauth/trusted-issuers.ts`) ; une collection neuve, donc sans doublon",
  },
];
