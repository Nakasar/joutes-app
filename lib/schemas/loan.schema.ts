import { z } from "zod";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date attendue au format AAAA-MM-JJ");
const objectId = z.string().regex(/^[0-9a-fA-F]{24}$/);

export const loanItemType = z.enum(["card", "product"]);

/** Prêter un exemplaire, à un joueur Joutes (`borrowerUserId`) ou à un nom libre. */
export const lendSchema = z
  .strictObject({
    itemType: loanItemType,
    entryId: objectId,
    /** Exemplaire d'un groupe : le groupe prête, un membre agit. */
    playGroupId: z.string().min(1).max(64).optional(),
    gameSlug: z.string().min(1).max(100).optional(),
    borrowerUserId: objectId.optional(),
    borrowerName: z.string().trim().min(1).max(100).optional(),
    lentAt: isoDate.optional(),
    dueAt: isoDate.optional(),
    note: z.string().trim().max(300).optional(),
    remind: z.boolean().optional(),
  })
  .refine((data) => data.borrowerUserId || data.borrowerName, "À qui prêtez-vous cet exemplaire ?");

export const loanPatchSchema = z
  .strictObject({
    dueAt: isoDate.nullable().optional(),
    note: z.string().trim().max(300).nullable().optional(),
    remind: z.boolean().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, "Au moins un champ doit être modifié");

/** Rendre un exemplaire désigné par lui-même plutôt que par son prêt. */
export const returnEntrySchema = z.strictObject({
  itemType: loanItemType,
  entryId: objectId,
  playGroupId: z.string().min(1).max(64).optional(),
});

export const loanRequestSchema = z.strictObject({
  ownerId: objectId,
  itemType: loanItemType,
  itemId: z.string().min(1).max(100),
  gameSlug: z.string().min(1).max(100).optional(),
  wantedUntil: isoDate.optional(),
  message: z.string().trim().max(300).optional(),
});

export const loanRequestActionSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("accept"),
    entryId: objectId.optional(),
    dueAt: isoDate.optional(),
    note: z.string().trim().max(300).optional(),
    remind: z.boolean().optional(),
  }),
  z.strictObject({ action: z.literal("decline") }),
  z.strictObject({ action: z.literal("cancel") }),
]);
