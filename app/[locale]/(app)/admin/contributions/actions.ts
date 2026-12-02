"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/middleware/admin.ts";
import { listProposalIds, toObjectId, type ProposalQuery } from "@/lib/db/contribution-proposals.ts";
import {
  adminAdjustReputation,
  adminDecide,
  adminRejectAllOpen,
  adminSetTrust,
  adminSuspend,
} from "@/lib/contributions/service.ts";
import { isProposalGroup } from "@/lib/contributions/proposals.ts";

/*
 * Les actions de l'onglet Contributions de l'admin. `requireAdmin` vérifie la
 * session ; le service vérifie encore l'identifiant de l'admin qui agit.
 */

type ActionResult<T = undefined> = { success: true; value: T } | { success: false; error: string };

/** Ce que l'action groupée « étendre au filtre » sait du filtre affiché. */
export type AdminProposalFilter = {
  view: "propositions" | "a-trancher";
  gameId?: string;
  group?: string;
  search?: string;
};

/** Une action groupée touche 500 propositions au plus. */
const BULK_LIMIT = 500;

async function adminId(): Promise<string> {
  const session = await requireAdmin();
  return session.user.id;
}

function refresh() {
  revalidatePath("/admin/contributions");
  revalidatePath("/contributions/relire");
  revalidatePath("/account");
}

function queryOf(filter: AdminProposalFilter): ProposalQuery {
  return {
    statuses: ["pending"],
    needsAdmin: filter.view === "a-trancher" || undefined,
    gameId: filter.gameId ? (toObjectId(filter.gameId) ?? undefined) : undefined,
    group: isProposalGroup(filter.group) ? filter.group : undefined,
    search: filter.search?.trim() || undefined,
  };
}

export async function adminDecideProposals(input: {
  ids?: string[];
  filter?: AdminProposalFilter;
  verdict: "approve" | "reject";
  reason?: string;
  message?: string;
}): Promise<ActionResult<{ done: number; failed: number }>> {
  const by = await adminId();
  const ids = input.filter ? await listProposalIds(queryOf(input.filter), BULK_LIMIT) : (input.ids ?? []);
  if (ids.length === 0) return { success: false, error: "Aucune proposition sélectionnée." };
  const result = await adminDecide(by, ids, { verdict: input.verdict, reason: input.reason, message: input.message });
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: result.value };
}

export async function adminSuspendContributor(userId: string, days: number | null, note?: string): Promise<ActionResult> {
  const result = await adminSuspend(await adminId(), userId, days, note?.trim() || undefined);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: undefined };
}

export async function adminAdjustContributor(userId: string, delta: number, note: string): Promise<ActionResult> {
  const result = await adminAdjustReputation(await adminId(), userId, delta, note);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: undefined };
}

export async function adminSetContributorTrust(userId: string, revoke: boolean): Promise<ActionResult> {
  const result = await adminSetTrust(await adminId(), userId, revoke);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: undefined };
}

export async function adminRejectContributorOpen(userId: string, reason: string): Promise<ActionResult<{ done: number; failed: number }>> {
  const result = await adminRejectAllOpen(await adminId(), userId, reason);
  if (!result.ok) return { success: false, error: result.error };
  refresh();
  return { success: true, value: result.value };
}
