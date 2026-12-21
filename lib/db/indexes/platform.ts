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
    collection: "alert-incidents",
    keys: { lastAt: 1 },
    options: { expireAfterSeconds: 30 * 24 * 60 * 60 },
    why: "Oublie une panne un mois après sa dernière occurrence (`lib/alerts/report.ts`)",
  },
];
