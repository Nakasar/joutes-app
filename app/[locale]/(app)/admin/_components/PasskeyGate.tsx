"use client";

import { useState } from "react";
import { KeyRound } from "lucide-react";

import { Button } from "@/components/ui/button.tsx";
import { authClient } from "@/lib/auth-client.ts";

/** La seconde preuve de l'administration : rouvrir sa session avec sa clé. */
export function PasskeyGate() {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function unlock() {
    setPending(true);
    setFailed(false);
    const { error } = await authClient.signIn.passkey();
    if (!error) {
      window.location.reload();
      return;
    }
    setPending(false);
    setFailed(true);
  }

  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-4 px-4 py-24 text-center">
      <KeyRound className="size-10 text-muted-foreground" aria-hidden />
      <h1 className="text-2xl font-bold">Utilisez votre clé de connexion</h1>
      <p className="text-sm text-muted-foreground">
        L&apos;administration demande votre clé, en plus de votre compte.
      </p>
      <Button onClick={unlock} disabled={pending}>
        Continuer avec ma clé
      </Button>
      {failed && (
        <p role="alert" className="text-sm text-destructive">
          La clé n&apos;a pas été reconnue. Réessayez.
        </p>
      )}
    </div>
  );
}
