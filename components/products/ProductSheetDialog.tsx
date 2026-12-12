"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CornerDownRight, PencilLine } from "lucide-react";
import { Link } from "@/i18n/navigation.ts";
import { Button } from "@/components/ui/button.tsx";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog.tsx";
import ProductManager from "@/components/products/ProductManager.tsx";
import { ProposalPanel } from "@/components/contributions/ProposeProductDialog.tsx";
import { ProductResourcesSection } from "@/components/library/ProductResourcesSection.tsx";

/** La fiche ouverte : par un clic sur une tuile, un lien partagé ou le scanner. */
export type OpenProduct = {
  id: string;
  name: string;
  /** Code-barres qui l'a fait ouvrir. */
  code?: string;
};

/**
 * Fenêtre de la fiche d'un produit, commune au catalogue et à la collection.
 * Quand le scanner a mené ici depuis un autre jeu, un bandeau le dit et
 * propose d'y revenir.
 */
export default function ProductSheetDialog({
  product,
  gameSlug,
  gameName,
  apiBasePath,
  publicView,
  from,
  backHref,
  onClose,
  onChanged,
  onTrackingChanged,
}: {
  product: OpenProduct | null;
  gameSlug: string;
  gameName: string;
  apiBasePath?: string;
  /** Sans compte : la fiche du catalogue seule, sans exemplaires ni suivi. */
  publicView?: boolean;
  from?: { slug: string; name: string } | null;
  /** Le catalogue du jeu d'où l'on vient. */
  backHref?: string;
  onClose: () => void;
  onChanged?: (quantity: number) => void;
  onTrackingChanged?: () => void;
}) {
  const t = useTranslations("Collection.products");
  const tContrib = useTranslations("Contributions.sheet");
  // La fiche cède la place au formulaire de proposition, dans la même fenêtre.
  // Retenue par fiche : ouvrir une autre fiche revient à son contenu.
  const [proposingId, setProposingId] = useState<string | null>(null);
  const proposing = product !== null && proposingId === product.id;
  const setProposing = (value: boolean) => setProposingId(value && product ? product.id : null);
  const [reloadKey, setReloadKey] = useState(0);

  return (
    <Dialog open={product !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        {product && proposing && (
          <ProposalPanel
            target={{ gameSlug, productId: product.id }}
            onCancel={() => setProposing(false)}
            onDone={(done) => {
              setProposing(false);
              // Publiée directement : la fiche affichée a changé.
              if (done.status === "published") setReloadKey((key) => key + 1);
            }}
          />
        )}
        {product && !proposing && (
          <>
            {from && backHref ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-secondary/60 px-3 py-2 text-sm">
                <span className="flex items-center gap-2">
                  <CornerDownRight className="size-4 shrink-0 text-primary" />
                  {t("scan.otherGameBanner", { game: gameName, from: from.name })}
                </span>
                <Button variant="outline" size="sm" asChild>
                  <Link href={backHref}>{t("scan.backTo", { game: from.name })}</Link>
                </Button>
              </div>
            ) : null}
            <DialogHeader>
              <DialogTitle>{product.name || t("scan.productTitle")}</DialogTitle>
            </DialogHeader>
            <ProductManager
              key={reloadKey}
              gameSlug={gameSlug}
              productId={product.id}
              apiBasePath={apiBasePath}
              publicView={publicView}
              scannedCode={product.code}
              onChanged={onChanged}
              onTrackingChanged={onTrackingChanged}
            />
            <ProductResourcesSection gameSlug={gameSlug} productId={product.id} />
            {!publicView && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
                <span>{tContrib("prompt")}</span>
                <Button variant="outline" size="sm" onClick={() => setProposing(true)}>
                  <PencilLine />
                  {tContrib("propose")}
                </Button>
              </div>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
