"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";

import { Switch } from "@/components/ui/switch.tsx";
import { updateCollectionHiddenAction } from "./actions.ts";

/**
 * L'interrupteur « Cacher ma collection ». Il agit tout de suite, comme celui
 * de la visibilité de la vitrine : un réglage de confidentialité qui attendrait
 * un bouton « Enregistrer » laisserait croire qu'il protège déjà.
 */
export default function CollectionPrivacyManager({ initialHidden }: { initialHidden: boolean }) {
  const t = useTranslations("Account.profile.privacy");
  const [hidden, setHidden] = useState(initialHidden);
  const [saving, setSaving] = useState(false);

  const toggle = async (next: boolean) => {
    setHidden(next);
    setSaving(true);
    try {
      const result = await updateCollectionHiddenAction(next);
      if (!result.success) throw new Error(result.error);
      toast.success(next ? t("hiddenToast") : t("visibleToast"));
    } catch {
      // L'écran ne garde pas un réglage que la base n'a pas : le joueur
      // croirait sa collection cachée.
      setHidden(!next);
      toast.error(t("error"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <label className="flex cursor-pointer items-start justify-between gap-4 rounded-lg border p-4">
        <span className="flex flex-col gap-1">
          <span className="text-[15px] font-semibold">{t("hideCollection")}</span>
          <span className="text-sm text-muted-foreground">
            {hidden ? t("hiddenHint") : t("visibleHint")}
          </span>
        </span>
        <Switch
          checked={hidden}
          disabled={saving}
          onCheckedChange={(value) => void toggle(value)}
          aria-label={t("hideCollection")}
          className="mt-1"
        />
      </label>
      <p className="text-xs text-muted-foreground">{t("stillVisible")}</p>
    </div>
  );
}
