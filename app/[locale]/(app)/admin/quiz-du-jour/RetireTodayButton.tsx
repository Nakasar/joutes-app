"use client";

import { useTransition } from "react";
import { Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation.ts";
import { Button } from "@/components/ui/button";
import { retireQuestionAction } from "./actions";

/** Retire la question posée aujourd'hui et passe à la suivante, après confirmation. */
export default function RetireTodayButton({ questionId, answered, onRetired }: { questionId: string; answered: number; onRetired?: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const retire = () =>
    start(async () => {
      const answers = answered === 0 ? "" : answered === 1 ? "La réponse déjà donnée sera annulée. " : `Les ${answered} réponses déjà données seront annulées. `;
      if (
        !window.confirm(
          `Retirer cette question du jour et passer à une autre ? ${answers}Les joueurs concernés sont prévenus et gardent leur série ; les contestations ouvertes sont retenues.`
        )
      )
        return;
      const result = await retireQuestionAction(questionId);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(result.value);
      onRetired?.();
      router.refresh();
    });

  return (
    <Button type="button" variant="destructive" size="sm" disabled={pending} onClick={retire}>
      {pending ? <Loader2 className="animate-spin" /> : <RefreshCw />}
      Retirer et remplacer
    </Button>
  );
}
