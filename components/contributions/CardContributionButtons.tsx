"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Languages, PencilLine } from "lucide-react";
import { useRouter } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import ProposeCardDialog, { type CardProposalMode } from "./ProposeCardDialog";

/**
 * Sur la fiche d'une carte : proposer une correction (nom, texte, propriétés)
 * ou une traduction. Relues par la communauté, sauf pour un contributeur en
 * confiance.
 */
export default function CardContributionButtons({ gameSlug, cardId }: { gameSlug: string; cardId: string }) {
  const t = useTranslations("Contributions.card");
  const router = useRouter();
  const [mode, setMode] = useState<CardProposalMode | null>(null);
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="outline" size="sm" onClick={() => setMode("edit")}>
        <PencilLine />
        {t("editTrigger")}
      </Button>
      <Button variant="outline" size="sm" onClick={() => setMode("translation")}>
        <Languages />
        {t("translateTrigger")}
      </Button>
      <ProposeCardDialog
        open={mode !== null}
        onOpenChange={(open) => !open && setMode(null)}
        gameSlug={gameSlug}
        cardId={cardId}
        mode={mode ?? "edit"}
        onDone={(done) => {
          if (done.status === "published") router.refresh();
        }}
      />
    </div>
  );
}
