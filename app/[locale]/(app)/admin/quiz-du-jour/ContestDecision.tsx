"use client";

import { useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation.ts";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { decideContestsAction } from "./actions";

/**
 * Trancher les contestations ouvertes d'une question. « Corriger » suppose que
 * la réponse vient d'être corrigée et enregistrée dans l'éditeur au-dessus :
 * toutes les réponses des joueurs sont alors recorrigées.
 */
export default function ContestDecision({ questionId, open, answered, live = false }: { questionId: string; open: number; answered: number; live?: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [pending, start] = useTransition();

  const decide = (decision: "maintain" | "correct" | "retire", confirmation: string) =>
    start(async () => {
      if (!window.confirm(confirmation)) return;
      const result = await decideContestsAction(questionId, decision, note);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success(
        result.value.summary ?? (decision === "correct"
          ? `${result.value.closed} contestation(s) retenue(s), ${result.value.regraded} réponse(s) recorrigée(s)`
          : `${result.value.closed} contestation(s) close(s)`)
      );
      setNote("");
      router.refresh();
    });

  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-destructive/40 bg-destructive/5 p-4">
      <p className="text-sm">
        <strong>{open}</strong> contestation{open > 1 ? "s" : ""} à trancher. Les joueurs sont prévenus de la décision ; une contestation retenue rapporte 5 de Réputation.
      </p>
      <Textarea aria-label="Un mot d'explication pour les joueurs (facultatif)" rows={2} value={note} onChange={(event) => setNote(event.target.value)} placeholder="Un mot d'explication pour les joueurs (facultatif)" />
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={pending} onClick={() => decide("maintain", "Maintenir la réponse et rejeter les contestations ouvertes ?")}>
          {pending && <Loader2 className="animate-spin" />}
          Maintenir la réponse
        </Button>
        <Button disabled={pending} onClick={() => decide("correct", `La réponse a bien été corrigée et enregistrée ? Les ${answered} réponses des joueurs vont être recorrigées.`)}>
          Réponse corrigée : recorriger et clore
        </Button>
        <Button variant="destructive" disabled={pending} onClick={() => decide("retire", live ? `Retirer cette question du jour, retenir les contestations, annuler les réponses (${answered}) et passer à une autre question ?` : "Retirer la question et retenir les contestations ?")}>
          Retirer la question
        </Button>
      </div>
    </div>
  );
}
