import { z } from "zod";

import { externalUrl } from "@/lib/lairs/urls";
import { isAppBlobImageUrl } from "@/lib/media/blob-image-url";
import {
  COLLECTION_VISIBILITIES,
  LIBRARY_REVIEW_TAGS,
  MAX_COLLECTION_ITEMS,
  MAX_LINKS_PER_RESOURCE,
  RESOURCE_KINDS,
  RESOURCE_LANGUAGES,
  RESOURCE_LICENSES,
  RESOURCE_VISIBILITIES,
} from "@/lib/library/model";

/**
 * Ce qu'un joueur écrit quand il publie dans la librairie, et ce qu'il envoie
 * pour noter ou ranger une ressource. Les mêmes schémas servent au site, à
 * l'API REST et au MCP.
 */

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value.length > 0 ? value : undefined))
    .optional();

const smallInt = (max: number) => z.number().int().min(1).max(max).optional();
const hours = z.number().min(0.5).max(500).optional();

export const playInfoSchema = z
  .object({
    playersMin: smallInt(30),
    playersMax: smallInt(30),
    sessionsMin: smallInt(200),
    sessionsMax: smallInt(200),
    hoursMin: hours,
    hoursMax: hours,
    era: optionalText(80),
    level: optionalText(80),
    themes: z.array(z.string().trim().min(1).max(40)).max(8).optional(),
  })
  .refine((play) => !play.playersMin || !play.playersMax || play.playersMin <= play.playersMax, {
    message: "Le nombre de joueurs minimum dépasse le maximum",
    path: ["playersMax"],
  })
  .refine((play) => !play.sessionsMin || !play.sessionsMax || play.sessionsMin <= play.sessionsMax, {
    message: "Le nombre de séances minimum dépasse le maximum",
    path: ["sessionsMax"],
  })
  .refine((play) => !play.hoursMin || !play.hoursMax || play.hoursMin <= play.hoursMax, {
    message: "La durée minimum dépasse le maximum",
    path: ["hoursMax"],
  });

/** La couverture : une image de notre propre stockage, jamais une adresse tierce (qui verrait l'IP des lecteurs). */
const coverUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine(isAppBlobImageUrl, { message: "La couverture doit être une image déposée sur Joutes" });

export const resourceLinkSchema = z.object({
  url: z
    .string()
    .trim()
    .max(2048)
    .refine((value) => externalUrl(value) !== null, { message: "L'adresse doit être en http(s)" }),
  label: z.string().trim().min(1).max(80),
});

/** Création et modification : tous les champs, la modification n'envoyant que ceux qui changent. */
export const resourceInputSchema = z.object({
  kind: z.enum(RESOURCE_KINDS),
  title: z.string().trim().min(1, "Le titre est requis").max(140, "Le titre est trop long"),
  summary: optionalText(600),
  body: optionalText(60_000),
  gameId: z.string().trim().max(64).optional(),
  productIds: z.array(z.string().trim().min(1).max(120)).max(10).optional(),
  language: z.enum(RESOURCE_LANGUAGES).default("fr"),
  visibility: z.enum(RESOURCE_VISIBILITIES).default("private"),
  playGroupId: z.string().trim().max(64).optional(),
  license: z.enum(RESOURCE_LICENSES).default("cc-by-nc"),
  /** « J'ai écrit ce contenu ou j'ai le droit de le partager. » Exigé pour toute visibilité autre que privée. */
  rightsAttested: z.boolean().optional(),
  play: playInfoSchema.optional(),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
  links: z.array(resourceLinkSchema).max(MAX_LINKS_PER_RESOURCE).optional(),
  coverUrl: coverUrlSchema.optional(),
});

export type ResourceInput = z.infer<typeof resourceInputSchema>;

/**
 * Une modification : les champs absents ne changent pas. Les valeurs par défaut
 * de la création (langue, visibilité, licence) sont retirées, sinon Zod les
 * remettrait à chaque modification partielle.
 */
export const resourcePatchSchema = resourceInputSchema.partial().extend({
  language: z.enum(RESOURCE_LANGUAGES).optional(),
  visibility: z.enum(RESOURCE_VISIBILITIES).optional(),
  license: z.enum(RESOURCE_LICENSES).optional(),
  summary: z.string().trim().max(600).nullable().optional(),
  body: z.string().trim().max(60_000).nullable().optional(),
  gameId: z.string().trim().max(64).nullable().optional(),
  playGroupId: z.string().trim().max(64).nullable().optional(),
  play: playInfoSchema.nullable().optional(),
  coverUrl: z.union([coverUrlSchema, z.literal("")]).nullable().optional(),
});

export type ResourcePatch = z.infer<typeof resourcePatchSchema>;

/** Un fichier déposé dans le magasin de blobs, à rattacher à la ressource. */
export const attachFileSchema = z.object({
  url: z.string().trim().url().max(2048),
  name: z.string().trim().min(1).max(200),
  label: optionalText(80),
  gmOnly: z.boolean().optional(),
});

export const fileUpdateSchema = z.object({
  label: z.string().trim().max(80).nullable().optional(),
  gmOnly: z.boolean().optional(),
});

export const newVersionSchema = z.object({
  number: z.string().trim().min(1).max(20).optional(),
  notes: optionalText(500),
});

export const reviewInputSchema = z.object({
  rating: z.number().int().min(1).max(5),
  tags: z.array(z.enum(LIBRARY_REVIEW_TAGS)).max(LIBRARY_REVIEW_TAGS.length).default([]),
  text: optionalText(2000),
  /** A mené (gm) ou joué (player) — facultatif, pour les scénarios. */
  role: z.enum(["gm", "player", "reader"]).optional(),
});

export type ReviewInput = z.infer<typeof reviewInputSchema>;

export const collectionItemSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("resource"), id: z.string().trim().min(1).max(64), note: optionalText(300) }),
  z.object({
    type: z.literal("product"),
    id: z.string().trim().min(1).max(120),
    gameId: z.string().trim().min(1).max(64),
    note: optionalText(300),
  }),
]);

export const collectionInputSchema = z.object({
  title: z.string().trim().min(1, "Le titre est requis").max(120),
  description: optionalText(1000),
  gameId: z.string().trim().max(64).optional(),
  visibility: z.enum(COLLECTION_VISIBILITIES).default("public"),
  items: z.array(collectionItemSchema).max(MAX_COLLECTION_ITEMS).optional(),
});

export const collectionPatchSchema = collectionInputSchema.partial().extend({
  visibility: z.enum(COLLECTION_VISIBILITIES).optional(),
  description: z.string().trim().max(1000).nullable().optional(),
  gameId: z.string().trim().max(64).nullable().optional(),
});

export const LIBRARY_SORTS = ["popular", "recent", "rating", "favorites"] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];

export const PLAYER_BUCKETS = ["1-2", "3-5", "6+"] as const;
export const LENGTH_BUCKETS = ["oneShot", "short", "campaign"] as const;

export const resourceSearchSchema = z.object({
  q: z.string().trim().max(120).optional(),
  gameId: z.string().trim().max(64).optional(),
  kind: z.enum(RESOURCE_KINDS).optional(),
  productId: z.string().trim().max(120).optional(),
  language: z.enum(RESOURCE_LANGUAGES).optional(),
  players: z.enum(PLAYER_BUCKETS).optional(),
  length: z.enum(LENGTH_BUCKETS).optional(),
  format: z.enum(["online", "files"]).optional(),
  authorId: z.string().trim().max(64).optional(),
  sort: z.enum(LIBRARY_SORTS).default("popular"),
  page: z.coerce.number().int().min(1).max(500).default(1),
  limit: z.coerce.number().int().min(1).max(60).default(24),
});

export type ResourceSearch = z.infer<typeof resourceSearchSchema>;
