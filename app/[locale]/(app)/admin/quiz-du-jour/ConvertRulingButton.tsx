"use client";

import { useState, useTransition } from "react";
import { Loader2, Sparkles } from "lucide-react";
import { useRouter } from "@/i18n/navigation.ts";
import { Button } from "@/components/ui/button";
import { convertRulingAction } from "./actions";

/** Convertit un ruling en question par l'IA (et ses traductions), puis ouvre l'éditeur pour la relire. */
export default function ConvertRulingButton({ gameId, errataId }: { gameId: string; errataId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  return (
    <div className="flex shrink-0 flex-col items-end gap-1">
      <Button
        size="sm"
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const result = await convertRulingAction(gameId, errataId);
            if (result.success) router.push(`/admin/quiz-du-jour/${result.value.id}`);
            else setError(result.error);
          })
        }
      >
        {pending ? <Loader2 className="animate-spin" /> : <Sparkles />}
        {pending ? "Conversion et traductions…" : "Convertir par IA"}
      </Button>
      {error && <span className="max-w-64 text-right text-xs text-destructive">{error}</span>}
    </div>
  );
}
