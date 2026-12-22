'use client';

import {useState} from "react";
import {useRouter} from "@/i18n/navigation.ts";
import {Button} from "@/components/ui/button.tsx";
import {ConfirmDialog} from "@/components/ui/confirm-dialog.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Key} from "lucide-react";
import {authClient} from "@/lib/auth-client.ts";

export function AddPassKeyButton() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function add() {
    setPending(true);
    setError(null);
    const { error: failure } = await authClient.passkey.addPasskey({ name: name.trim() || undefined });
    setPending(false);
    if (failure) {
      setError("La clé n'a pas été enregistrée. Réessayez, ou vérifiez que cet appareil accepte les clés de connexion.");
      return;
    }
    setName("");
    router.refresh();
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <Input
          className="max-w-xs"
          aria-label="Nom de la clé"
          placeholder="Nom de la clé (téléphone, ordinateur…)"
          maxLength={60}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button onClick={add} disabled={pending}>
          <Key />
          Ajouter une clé de connexion
        </Button>
      </div>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </div>
  )
}

export function DeletePassKeyButton({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function remove() {
    setPending(true);
    setFailed(false);
    const { error } = await authClient.passkey.deletePasskey({ id });
    setPending(false);
    setOpen(false);
    if (error) setFailed(true);
    else router.refresh();
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button variant="destructive" size="sm" onClick={() => setOpen(true)}>
        Supprimer
      </Button>
      {failed && <p role="alert" className="text-sm text-destructive">La clé n&apos;a pas été supprimée.</p>}
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title="Supprimer cette clé ?"
        description="Vous ne pourrez plus vous connecter avec elle."
        confirmLabel="Supprimer"
        destructive
        busy={pending}
        onConfirm={remove}
      />
    </div>
  )
}

export function LinkProviderButton({ provider }: { provider: string }) {
  return (
    <Button variant="default" size="sm" onClick={async () => {
      await authClient.linkSocial({
        provider,
        callbackURL: "/account/security",
      })
    }}>
      Lier
    </Button>
  )
}
