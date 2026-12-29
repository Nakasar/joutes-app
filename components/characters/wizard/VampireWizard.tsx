"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation";
import { sheetFetch } from "@/components/characters/api";
import { FONTS } from "@/components/characters/sheet-theme";
import { parseVampireDraft, resumeStep, VampireScene, type VampireText } from "@/components/characters/wizard/VampireScene";
import { emptyDraft, evaluateDraft, type VampireDraft, type VampireStep } from "@/lib/sheets/wizards/vampire/engine";
import { vampireSheetValues, VAMPIRE_TEMPLATE_ID } from "@/lib/sheets/wizards/vampire/sheet";
import "./vampire-wizard.css";

const STORAGE = (userId: string) => `joutes:wizard:vampire:${userId}`;
/** « simple » : les mêmes écrans en formulaire ; sinon la mise en scène plein écran (par défaut). */
const MODE_STORAGE = "joutes:wizard:vampire:mode";

/** Le stockage du navigateur peut être plein ou refusé : le brouillon reste alors en mémoire. */
const store = {
  read(key: string): string | null {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write(key: string, value: string | null) {
    try {
      if (value === null) window.localStorage.removeItem(key);
      else window.localStorage.setItem(key, value);
    } catch {
      // Rien à faire.
    }
  },
};

/**
 * L'assistant de création de Vampire : La Mascarade, d'après le tutoriel « Crée
 * ton vampire ». Il aboutit à la fiche officielle remplie, qui reste modifiable.
 */
export function VampireWizard({ userId, gameId, charactersHref, campaigns }: { userId: string; gameId: string; charactersHref: string; campaigns: { id: string; name: string }[] }) {
  const t = useTranslations("Characters.wizard.vampire");
  const locale = useLocale();
  const router = useRouter();
  const [draft, setDraft] = useState<VampireDraft>(emptyDraft);
  const [step, setStep] = useState<VampireStep>("clan");
  const [loaded, setLoaded] = useState(false);
  const [resumed, setResumed] = useState(false);
  const [simple, setSimple] = useState(false);
  const [campaignId, setCampaignId] = useState("");
  const [busy, setBusy] = useState(false);
  const result = useMemo(() => evaluateDraft(draft), [draft]);

  useEffect(() => {
    const saved = parseVampireDraft(store.read(STORAGE(userId)), emptyDraft());
    /* eslint-disable react-hooks/set-state-in-effect -- le stockage n'existe que dans le navigateur */
    if (saved?.clan) {
      setDraft(saved);
      setResumed(true);
      setStep(resumeStep(saved, evaluateDraft(saved)));
    }
    setSimple(store.read(MODE_STORAGE) === "simple");
    setLoaded(true);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [userId]);

  useEffect(() => {
    if (loaded) store.write(STORAGE(userId), JSON.stringify({ ...draft, step }));
  }, [draft, step, loaded, userId]);

  async function create() {
    if (busy) return;
    setBusy(true);
    try {
      const { name, values } = vampireSheetValues(draft, result, locale === "fr");
      const { id } = await sheetFetch<{ id: string }>("/api/characters", {
        method: "POST",
        json: { templateId: VAMPIRE_TEMPLATE_ID, gameId, name, values, ...(campaignId ? { campaignId } : {}) },
      });
      store.write(STORAGE(userId), null);
      toast.success(t("created"));
      router.push(`/characters/${id}`);
    } catch (error) {
      toast.error((error as Error).message);
      setBusy(false);
    }
  }

  // Rien avant d'avoir lu le brouillon et le mode : le formulaire ne clignote pas avant la scène.
  if (!loaded) return <div className="min-h-[60vh]" />;
  return (
    <div className={FONTS.vampire}>
      <VampireScene
        draft={draft}
        setDraft={setDraft}
        result={result}
        t={t as unknown as VampireText}
        step={step}
        go={(target) => {
          setStep(target);
          if (simple) window.scrollTo({ top: 0 });
        }}
        simple={simple}
        onSimple={(value) => {
          setSimple(value);
          store.write(MODE_STORAGE, value ? "simple" : "scene");
        }}
        resumed={resumed}
        onRestart={() => {
          if (!window.confirm(t("restartConfirm"))) return;
          setDraft(emptyDraft());
          setResumed(false);
          setStep("clan");
        }}
        onQuit={() => router.push(charactersHref)}
        onCreate={create}
        busy={busy}
        campaigns={campaigns}
        campaignId={campaignId}
        onCampaign={setCampaignId}
      />
    </div>
  );
}
