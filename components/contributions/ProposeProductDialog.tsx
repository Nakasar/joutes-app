"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { ProductSnapshot } from "@/lib/contributions/proposals";
import {
  getProposalContext,
  getProposalForEdit,
  type ProposalContext,
} from "@/app/[locale]/(app)/contributions/actions";
import ProductProposalForm, { type ProposalFormDone } from "./ProductProposalForm";

type Loaded = {
  context: ProposalContext;
  initial?: ProductSnapshot;
  source?: string;
  message?: string;
};

export type ProposalTarget = {
  gameSlug?: string;
  productId?: string;
  barcode?: { code: string; attribute: "isbn" | "ean" };
  proposalId?: string;
};

function modeOf(target: ProposalTarget) {
  return target.proposalId ? "resubmit" : target.productId ? "edit" : "create";
}

/** Charge la fiche et les droits de son auteur ; rend le titre, la description et le formulaire. */
function useProposal(open: boolean, { gameSlug, productId, proposalId }: ProposalTarget) {
  // Le résultat est rangé avec la demande qui l'a produit : une autre demande
  // (autre fiche, réouverture) se lit comme un chargement, sans remise à zéro.
  const request = open ? `${gameSlug ?? ""}|${productId ?? ""}|${proposalId ?? ""}` : null;
  const [state, setState] = useState<{ request: string; loaded: Loaded | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    const settle = (loaded: Loaded | null, error: string | null) => {
      if (!cancelled) setState({ request, loaded, error });
    };
    const load = async () => {
      if (proposalId) {
        const result = await getProposalForEdit(proposalId);
        if (!result.success) settle(null, result.error);
        else
          settle(
            {
              context: result.value.context,
              initial: result.value.snapshot,
              source: result.value.source,
              message: result.value.message,
            },
            null
          );
        return;
      }
      if (!gameSlug) return;
      const result = await getProposalContext(gameSlug, productId);
      if (!result.success) settle(null, result.error);
      else settle({ context: result.value }, null);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [request, gameSlug, productId, proposalId]);

  const current = state && state.request === request ? state : null;
  return { loaded: current?.loaded ?? null, error: current?.error ?? null };
}

function useHeading(target: ProposalTarget, loaded: Loaded | null) {
  const t = useTranslations("Contributions.dialog");
  const mode = modeOf(target);
  const title =
    mode === "resubmit"
      ? t("resubmitTitle")
      : mode === "edit"
        ? t("editTitle")
        : target.barcode
          ? t("unknownCodeTitle")
          : t("createTitle");
  const description =
    mode === "create"
      ? t("createDescription", { game: loaded?.context.game.name ?? "" })
      : mode === "edit"
        ? t("editDescription")
        : t("resubmitDescription");
  return { title, description };
}

function ProposalBody({
  target,
  loaded,
  error,
  onCancel,
  onDone,
}: {
  target: ProposalTarget;
  loaded: Loaded | null;
  error: string | null;
  onCancel: () => void;
  onDone: (done: ProposalFormDone) => void;
}) {
  const t = useTranslations("Contributions.dialog");
  const mode = modeOf(target);
  if (error) {
    return (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  }
  if (!loaded) {
    return (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        {t("loading")}
      </div>
    );
  }
  if (loaded.context.mineOpen && mode === "edit") {
    return <p className="text-sm text-muted-foreground">{t("alreadyOpen")}</p>;
  }
  return (
    <ProductProposalForm
      context={loaded.context}
      mode={mode}
      proposalId={target.proposalId}
      initial={loaded.initial}
      initialSource={loaded.source}
      initialMessage={loaded.message}
      barcode={target.barcode}
      onCancel={onCancel}
      onDone={onDone}
    />
  );
}

/**
 * La proposition dans une fenêtre déjà ouverte (la fiche produit) : le titre
 * de la fenêtre change, le contenu laisse place au formulaire.
 */
export function ProposalPanel({
  target,
  onCancel,
  onDone,
}: {
  target: ProposalTarget;
  onCancel: () => void;
  onDone: (done: ProposalFormDone) => void;
}) {
  const { loaded, error } = useProposal(true, target);
  const { title, description } = useHeading(target, loaded);
  return (
    <>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <ProposalBody target={target} loaded={loaded} error={error} onCancel={onCancel} onDone={onDone} />
    </>
  );
}

/**
 * La fenêtre de proposition. Trois usages : corriger une fiche (`productId`),
 * proposer un produit (`gameSlug` seul, avec ou sans code-barres scanné),
 * reprendre une proposition renvoyée (`proposalId`).
 */
export default function ProposeProductDialog({
  open,
  onOpenChange,
  onDone,
  ...target
}: ProposalTarget & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onDone?: (done: ProposalFormDone) => void;
}) {
  const { loaded, error } = useProposal(open, target);
  const { title, description } = useHeading(target, loaded);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <ProposalBody
          target={target}
          loaded={loaded}
          error={error}
          onCancel={() => onOpenChange(false)}
          onDone={(done) => {
            onOpenChange(false);
            onDone?.(done);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
