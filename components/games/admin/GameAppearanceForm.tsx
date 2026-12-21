"use client";

import { useRef, useState, useTransition } from "react";
import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { GameType } from "@/lib/types/Game";
import { GAME_TYPE_OPTIONS } from "@/lib/constants/game-types";
import {
  GAME_FEATURE_GROUPS,
  GROUP_FOR_GAME_TYPE,
  groupState,
  toggleGroup,
  type GameFeatureFlags,
} from "@/lib/constants/game-features";
import { Button } from "@/components/ui/button";
import RichTextEditor from "@/components/rich-text/RichTextEditor";
import { useRouter } from "@/i18n/navigation";
import { updateGame, updateGameFeatures } from "@/app/[locale]/(app)/admin/games/actions";
import { GameAccentPicker } from "@/components/games/admin/GameAccentPicker";
import { GamePortalConfigPicker } from "@/components/games/admin/GamePortalConfigPicker";
import type { GamePortalConfig } from "@/lib/games/portal-config";

export type ConfigurableGame = {
  id: string;
  name: string;
  slug: string | null;
  icon: string | null;
  banner: string | null;
  description: string;
  type: GameType;
  accentColor?: string | null;
  portalConfig?: GamePortalConfig | null;
  features: GameFeatureFlags;
};

const FIELD_CLASS =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus:border-transparent focus:ring-2 focus:ring-ring";

/**
 * L'apparence d'un jeu depuis sa page : bannière, icône, nom, type et
 * description. Le slug n'y est pas : le changer casse les liens partagés, ce
 * qui mérite l'écran complet de l'administration.
 *
 * Une image déposée est envoyée tout de suite, mais rien n'est écrit sur le
 * jeu avant « Enregistrer ».
 */
export function GameAppearanceForm({ game }: { game: ConfigurableGame }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [uploading, setUploading] = useState<"icon" | "banner" | null>(null);
  const [form, setForm] = useState({
    name: game.name,
    icon: game.icon ?? "",
    banner: game.banner ?? "",
    description: game.description,
    type: game.type,
    accentColor: game.accentColor ?? "",
    portalConfig: game.portalConfig ?? ({} as GamePortalConfig),
  });

  const upload = async (file: File, kind: "icon" | "banner") => {
    setUploading(kind);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/upload", { method: "POST", body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "Erreur lors de l'envoi de l'image");
      setForm((previous) => ({ ...previous, [kind]: data.url }));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erreur lors de l'envoi de l'image");
    } finally {
      setUploading(null);
    }
  };

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    startTransition(async () => {
      const hasPortalConfig = Boolean(
        form.portalConfig.quickDockPrimary ||
          form.portalConfig.quickDockShortcuts?.length ||
          form.portalConfig.bentoSpotlights?.length,
      );
      const result = await updateGame(game.id, {
        name: form.name,
        slug: game.slug ?? undefined,
        icon: form.icon || undefined,
        banner: form.banner || undefined,
        description: form.description,
        type: form.type,
        accentColor: form.accentColor,
        portalConfig: hasPortalConfig ? form.portalConfig : null,
      });
      if (!result.success) {
        toast.error(result.error ?? "L'apparence n'a pas pu être enregistrée.");
        return;
      }
      toast.success(`Apparence de ${form.name} enregistrée.`);
      router.refresh();
    });
  };

  // Le type ne coche rien tout seul ; il propose seulement le groupe qui va
  // avec, tant que celui-ci n'est pas entièrement actif.
  const suggestedId = GROUP_FOR_GAME_TYPE[form.type];
  const suggested = GAME_FEATURE_GROUPS.find((group) => group.id === suggestedId);
  const showSuggestion = suggested && groupState(suggested, game.features).state !== "on";

  const enableSuggested = () => {
    if (!suggested) return;
    startTransition(async () => {
      const result = await updateGameFeatures(game.id, toggleGroup(suggested, game.features));
      if (!result.success) {
        toast.error(result.error ?? "Le groupe n'a pas pu être activé.");
        return;
      }
      toast.success(`Groupe « ${suggested.label} » activé pour ${game.name}.`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <ImageField
        label="Bannière"
        hint="Paysage, 1920 × 600 conseillé. Sans bannière, le haut de la page se resserre."
        value={form.banner}
        busy={uploading === "banner"}
        onFile={(file) => upload(file, "banner")}
        onClear={() => setForm({ ...form, banner: "" })}
        shape="banner"
      />
      <ImageField
        label="Icône"
        hint="Carrée, 512 × 512. Reprise dans les menus et le fil d'Ariane."
        value={form.icon}
        busy={uploading === "icon"}
        onFile={(file) => upload(file, "icon")}
        onClear={() => setForm({ ...form, icon: "" })}
        shape="icon"
      />

      <div className="flex flex-col gap-1.5">
        <label htmlFor="config-game-name" className="text-sm font-medium text-foreground">
          Nom
        </label>
        <input
          id="config-game-name"
          required
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          className={FIELD_CLASS}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="config-game-type" className="text-sm font-medium text-foreground">
          Type
        </label>
        <select
          id="config-game-type"
          value={form.type}
          onChange={(e) => setForm({ ...form, type: e.target.value as GameType })}
          className={FIELD_CLASS}
        >
          {GAME_TYPE_OPTIONS.map(({ value, label }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
        {showSuggestion && (
          <div className="mt-1 flex items-center gap-3 rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-sm text-foreground">
            <span className="flex-1">
              Activer d&apos;un coup le groupe « {suggested.label} » ?
            </span>
            <Button type="button" size="sm" variant="outline" disabled={isPending} onClick={enableSuggested}>
              Activer
            </Button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="config-game-description" className="text-sm font-medium text-foreground">
          Description
        </label>
        <RichTextEditor
          id="config-game-description"
          variant="compact"
          rows={4}
          value={form.description}
          onChange={(description) => setForm({ ...form, description })}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="config-game-accent" className="text-sm font-medium text-foreground">
          Couleur d&apos;accent
        </label>
        <GameAccentPicker
          id="config-game-accent"
          value={form.accentColor}
          onChange={(accentColor) => setForm({ ...form, accentColor })}
        />
      </div>

      <div className="flex flex-col gap-2 border-t border-border pt-4">
        <span className="text-sm font-medium text-foreground">
          Accès rapide &amp; Atelier Bento
        </span>
        <GamePortalConfigPicker
          idPrefix="config-game-portal"
          slug={game.slug}
          features={game.features}
          value={form.portalConfig}
          onChange={(portalConfig) => setForm({ ...form, portalConfig })}
        />
      </div>

      <Button type="submit" disabled={isPending || uploading !== null} className="self-end">
        {isPending ? "Enregistrement…" : "Enregistrer"}
      </Button>
    </form>
  );
}

function ImageField({
  label,
  hint,
  value,
  busy,
  onFile,
  onClear,
  shape,
}: {
  label: string;
  hint: string;
  value: string;
  busy: boolean;
  onFile: (file: File) => void;
  onClear: () => void;
  shape: "banner" | "icon";
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const zone = (
    <button
      type="button"
      onClick={() => input.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file?.type.startsWith("image/")) onFile(file);
      }}
      disabled={busy}
      aria-label={`${value ? "Remplacer" : "Ajouter"} : ${label.toLowerCase()}`}
      className={`relative flex shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-dashed text-sm transition-colors ${
        over ? "border-sky-500 bg-sky-500/10" : "border-border bg-card hover:border-sky-500/60"
      } ${shape === "banner" ? "aspect-[16/5] w-full" : "size-[72px]"}`}
    >
      {value ? (
        // eslint-disable-next-line @next/next/no-img-element -- image envoyée par l'admin, servie telle quelle
        <img src={value} alt="" className="absolute inset-0 size-full object-cover" />
      ) : shape === "banner" ? (
        <span className="flex flex-col items-center gap-1 px-6 text-center">
          <span className="font-semibold text-sky-700 dark:text-sky-400">Déposer une image ou parcourir</span>
          <span className="text-xs text-muted-foreground">{hint}</span>
        </span>
      ) : (
        <ImagePlus className="size-6 text-sky-700 dark:text-sky-400" aria-hidden />
      )}
      {busy && (
        <span className="absolute inset-0 flex items-center justify-center bg-background/70">
          <Loader2 className="size-5 animate-spin" aria-hidden />
        </span>
      )}
    </button>
  );

  return (
    <div className="flex flex-col gap-1.5">
      <input
        ref={input}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) onFile(file);
          e.target.value = "";
        }}
      />
      {shape === "banner" ? (
        <>
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-foreground">{label}</span>
            {value && <ClearButton label={label} onClear={onClear} />}
          </div>
          {zone}
        </>
      ) : (
        <div className="flex items-center gap-4">
          {zone}
          <div className="min-w-0 flex-1">
            <span className="block text-sm font-medium text-foreground">{label}</span>
            <span className="block text-xs text-muted-foreground">{hint}</span>
          </div>
          {value && <ClearButton label={label} onClear={onClear} />}
        </div>
      )}
    </div>
  );
}

function ClearButton({ label, onClear }: { label: string; onClear: () => void }) {
  return (
    <button
      type="button"
      onClick={onClear}
      className="inline-flex h-9 items-center gap-1.5 rounded-md px-2 text-sm text-destructive hover:bg-destructive/10"
    >
      <Trash2 className="size-4" aria-hidden />
      Retirer<span className="sr-only"> : {label.toLowerCase()}</span>
    </button>
  );
}
