import { z } from "zod";
import { PLAY_OUTCOMES, PLAY_ROLES, REVIEW_TAGS, TRACKING_STATUSES } from "@/lib/products/tracking";

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Date attendue au format AAAA-MM-JJ");

/**
 * Modifier le suivi d'un titre : statut, notes, scénarios cochés d'un recueil.
 * `null` efface ; un champ absent ne change pas.
 */
export const trackingPatchSchema = z
  .object({
    status: z.enum(TRACKING_STATUSES).nullable().optional(),
    notes: z.string().max(5000, "Les notes sont trop longues").nullable().optional(),
    parts: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
  })
  .strict();

export type TrackingPatch = z.infer<typeof trackingPatchSchema>;

/** Une partie, à l'ajout comme à la modification : la modification la remplace en entier, rôle et issue compris. */
export const playInputSchema = z
  .object({
    role: z.enum(PLAY_ROLES),
    playGroupId: z.string().regex(/^[0-9a-f]{24}$/, "Groupe de jeu invalide").optional(),
    with: z.string().trim().max(120, "Le texte « avec qui » est trop long").optional(),
    startedAt: isoDate.optional(),
    endedAt: isoDate.optional(),
    sessions: z.number().int().min(1).max(500).optional(),
    minutes: z.number().int().min(1).max(60_000).optional(),
    players: z.number().int().min(1).max(30).optional(),
    outcome: z.enum(PLAY_OUTCOMES),
    rating: z.number().int().min(1).max(5).optional(),
    tags: z.array(z.enum(REVIEW_TAGS)).max(REVIEW_TAGS.length).optional(),
    scenario: z.string().trim().min(1).max(200).optional(),
    note: z.string().max(2000, "La note est trop longue").optional(),
  })
  .strict()
  .refine((play) => !play.startedAt || !play.endedAt || play.startedAt <= play.endedAt, {
    message: "La fin précède le début",
    path: ["endedAt"],
  })
  // L'avis se donne sur une partie arrivée à son terme : une partie en cours
  // n'a pas encore d'avis.
  .refine((play) => play.outcome !== "inProgress" || (play.rating === undefined && !play.tags?.length), {
    message: "Une partie en cours n'a pas encore d'avis",
    path: ["rating"],
  });

export type PlayInput = z.infer<typeof playInputSchema>;
