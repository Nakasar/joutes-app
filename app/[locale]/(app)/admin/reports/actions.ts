"use server";

import { requireAdmin } from "@/lib/middleware/admin.ts";
import {
  deleteReportedContentAs,
  ignoreReportedContentAs,
  restoreIgnoredReportsAs,
  type IgnoreResult,
  type ModerationInput,
  type ModerationResult,
} from "@/lib/admin/reports.ts";

export type { IgnoreResult, ModerationResult };

/** L'identifiant de l'administrateur connecté, ou `null`. */
async function adminId(): Promise<string | null> {
  try {
    return (await requireAdmin()).user.id;
  } catch {
    return null;
  }
}

const FORBIDDEN = { success: false, error: "Accès non autorisé" } as const;

/** Voir `ignoreReportedContentAs` (`lib/admin/reports.ts`). */
export async function ignoreReportedContentAction(input: ModerationInput): Promise<IgnoreResult> {
  const actorId = await adminId();
  return actorId ? ignoreReportedContentAs(actorId, input) : FORBIDDEN;
}

/** Voir `deleteReportedContentAs` (`lib/admin/reports.ts`). */
export async function deleteReportedContentAction(input: ModerationInput): Promise<ModerationResult> {
  const actorId = await adminId();
  return actorId ? deleteReportedContentAs(actorId, input) : FORBIDDEN;
}

/** Voir `restoreIgnoredReportsAs` (`lib/admin/reports.ts`). */
export async function restoreIgnoredReportsAction(
  input: ModerationInput & { ignoredAt: string }
): Promise<ModerationResult> {
  return (await adminId()) ? restoreIgnoredReportsAs(input) : FORBIDDEN;
}
