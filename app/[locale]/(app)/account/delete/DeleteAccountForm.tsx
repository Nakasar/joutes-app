"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";

import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";

export default function DeleteAccountForm({ email }: { email: string }) {
  const t = useTranslations("DeleteAccount");
  const [typed, setTyped] = useState("");
  const [status, setStatus] = useState<"idle" | "pending" | "failed" | "admin">("idle");
  const word = t("form.word");
  const matches = typed.trim().toUpperCase() === word;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!matches || status === "pending") return;
    setStatus("pending");
    try {
      const response = await fetch("/api/users/me", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      if (response.ok) {
        // Rechargement complet : la session n'existe plus, rien de ce qui est
        // en mémoire ne doit survivre.
        window.location.href = "/";
        return;
      }
      const body = await response.json().catch(() => null);
      setStatus(body?.code === "ADMIN" ? "admin" : "failed");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4 rounded-xl border border-destructive/50 p-5">
      <p className="text-sm">{t("form.account", { email })}</p>
      <div className="space-y-2">
        <Label htmlFor="delete-account-confirm">{t("form.label", { word })}</Label>
        <Input
          id="delete-account-confirm"
          autoComplete="off"
          autoCapitalize="characters"
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          disabled={status === "pending"}
        />
      </div>
      {(status === "failed" || status === "admin") && (
        <p role="alert" className="text-sm text-destructive">
          {t(`form.${status}`)}
        </p>
      )}
      <Button type="submit" variant="destructive" disabled={!matches || status === "pending"}>
        {status === "pending" ? t("form.pending") : t("form.submit")}
      </Button>
    </form>
  );
}
