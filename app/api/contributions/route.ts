import { NextResponse, type NextRequest } from "next/server";
import { headers } from "next/headers";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { countAuthorProposalsByStatus, listProposals } from "@/lib/db/contribution-proposals";
import {
  expireOverdue,
  getContributorContext,
  proposeCardEdit,
  proposeCardTranslation,
  proposeProduct,
} from "@/lib/contributions/service";
import { toProposalViews } from "@/lib/contributions/view";
import {
  PAGE_SIZES,
  PROPOSAL_STATUSES,
  decodeProposalCursor,
  encodeProposalCursor,
  type ProposalStatus,
} from "@/lib/contributions/proposals";
import { rankProgress } from "@/lib/contributions/reputation";
import { getProposalContext } from "@/app/[locale]/(app)/contributions/actions";

/*
 * Les contributions depuis l'app mobile : « proposer et suivre ».
 *
 * GET  /api/contributions                  mes propositions (curseur `cursor`, `status`) et ma situation
 * GET  /api/contributions?view=context&game=…&product=…
 *                                          ce que le formulaire de proposition d'un produit doit savoir
 * POST /api/contributions                  déposer une proposition (produit, correction ou traduction de carte)
 *
 * Toutes les règles (rang, confiance, suspension, plafond) sont celles du site :
 * `lib/contributions/service.ts`. La relecture reste sur le site.
 */

const fieldValue = z.union([z.string(), z.number(), z.boolean(), z.array(z.string())]);
const snapshotSchema = z.object({
  name: z.string().max(300),
  kind: z.string().max(40).default(""),
  setCode: z.string().max(40).optional(),
  image: z.string().max(1000).optional(),
  text: z.string().max(5000).optional(),
  attributes: z.record(z.string(), fieldValue).default({}),
});
const common = { gameId: z.string(), source: z.string().max(300), message: z.string().max(1000).optional() };
const bodySchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("product"), productId: z.string().optional(), snapshot: snapshotSchema, addToCollection: z.boolean().optional(), ...common }),
  z.object({ type: z.literal("card.edit"), cardId: z.string(), snapshot: snapshotSchema, ...common }),
  z.object({ type: z.literal("card.translation"), cardId: z.string(), lang: z.string(), name: z.string().optional(), text: z.string().optional(), ...common }),
]);

async function sessionUserId(): Promise<string | null> {
  const session = await auth.api.getSession({ headers: await headers() });
  return session?.user?.id ?? null;
}

export async function GET(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const params = request.nextUrl.searchParams;

  if (params.get("view") === "context") {
    const game = params.get("game");
    if (!game) return NextResponse.json({ error: "Jeu manquant." }, { status: 400 });
    const result = await getProposalContext(game, params.get("product") ?? undefined);
    return result.success ? NextResponse.json(result.value) : NextResponse.json({ error: result.error }, { status: 404 });
  }

  await expireOverdue();
  const status = params.get("status");
  const statuses = status && (PROPOSAL_STATUSES as readonly string[]).includes(status) ? [status as ProposalStatus] : undefined;
  const limit = Math.min(50, Math.max(1, Number(params.get("limit")) || PAGE_SIZES.mine));
  const cursor = decodeProposalCursor(params.get("cursor"));
  const [page, context, counts] = await Promise.all([
    listProposals({ authorId: userId, statuses }, { limit, after: cursor }),
    cursor ? Promise.resolve(null) : getContributorContext(userId),
    cursor ? Promise.resolve(null) : countAuthorProposalsByStatus(userId),
  ]);
  const items = await toProposalViews(page.items);
  const progress = context ? rankProgress(context.summary.reputation) : null;
  return NextResponse.json({
    items,
    next: page.next ? encodeProposalCursor(page.next) : null,
    // La situation ne vient qu'avec la première page.
    standing:
      context && progress
        ? {
            reputation: context.summary.reputation,
            rank: context.rank,
            next: progress.next,
            toNext: progress.toNext,
            ratio: progress.ratio,
            published: context.summary.published,
            reviews: context.summary.reviews,
            trusted: context.trust.trusted,
            suspended: context.suspended,
            canReview: context.rights.review,
          }
        : undefined,
    counts: counts ?? undefined,
  });
}

export async function POST(request: NextRequest) {
  const userId = await sessionUserId();
  if (!userId) return NextResponse.json({ error: "Non authentifié" }, { status: 401 });
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message ?? "Données invalides" }, { status: 400 });
  }
  const body = parsed.data;
  const result =
    body.type === "product"
      ? await proposeProduct(userId, body)
      : body.type === "card.edit"
        ? await proposeCardEdit(userId, body)
        : await proposeCardTranslation(userId, body);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json(result.value, { status: 201 });
}
