"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";

import { Medal } from "@/components/achievements/Medal.tsx";
import { EMBLEM_NAMES } from "@/components/achievements/emblems.ts";
import { Button } from "@/components/ui/button.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { useRouter } from "@/i18n/navigation.ts";
import { ACHIEVEMENT_METRICS, ACHIEVEMENT_METRIC_KEYS, type AchievementMetric } from "@/lib/achievements/metrics-catalog.ts";
import {
  ACHIEVEMENT_FAMILIES,
  ACHIEVEMENT_FAMILY_KEYS,
  ACHIEVEMENT_RANKS,
  RANK_LABELS,
  RANK_POINTS,
  familyOf,
  type AchievementFamily,
  type AchievementRank,
} from "@/lib/achievements/model.ts";
import { DEFAULT_STATUS_TONE, STATUS_TONE_OPTIONS, type StatusTone } from "@/lib/achievements/status-tone.ts";
import type { Achievement } from "@/lib/types/Achievement.ts";
import { createAchievementAction, updateAchievementAction } from "./actions.ts";
import { AchievementIconUploader } from "./AchievementIconUploader.tsx";

function Label({ children, htmlFor }: { children: React.ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="text-sm leading-none font-medium">
      {children}
    </label>
  );
}

const SELECT = "flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-xs";
const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

type TierRow = { rank: AchievementRank; threshold: string; points: string };

/**
 * Le formulaire d'un succès. Deux modes :
 * - **automatique** : une mesure et ses paliers (seuil et points par rang),
 *   gagné par le moteur quand le joueur agit ;
 * - **manuel** : un rang, accordé par l'équipe depuis un profil.
 *
 * L'aperçu de la médaille suit la saisie. La règle d'écriture est côté
 * serveur (`lib/achievements/admin-input.ts`), le formulaire ne fait que
 * proposer.
 */
export function AchievementForm({ initialData }: { initialData?: Achievement }) {
  const router = useRouter();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    key: initialData?.key ?? "",
    name: initialData?.name ?? "",
    description: initialData?.description ?? "",
    family: (initialData ? familyOf(initialData) : "joutes") as AchievementFamily,
    mode: (initialData?.mode === "auto" ? "auto" : "manual") as "auto" | "manual",
    rank: (initialData?.rank ?? "bronze") as AchievementRank,
    points: initialData && initialData.mode !== "auto" ? String(initialData.points ?? "") : "",
    metric: (initialData?.metric ?? "collection.cards") as AchievementMetric,
    emblem: initialData?.emblem ?? "",
    iconImage: initialData?.iconImage ?? "",
    isHidden: initialData?.isHidden ?? false,
    isStatus: initialData?.isStatus ?? false,
    statusTone: (initialData?.statusTone ?? DEFAULT_STATUS_TONE) as StatusTone,
    retired: initialData?.retired ?? false,
    seasonMonth: String(initialData?.season?.month ?? 10),
    seasonFrom: String(initialData?.season?.fromDay ?? 1),
    seasonTo: String(initialData?.season?.toDay ?? 31),
  });
  const [tiers, setTiers] = useState<TierRow[]>(
    initialData?.tiers?.map((tier) => ({ rank: tier.rank, threshold: String(tier.threshold), points: String(tier.points) })) ?? [
      { rank: "bronze", threshold: "1", points: "5" },
    ],
  );

  const set = <K extends keyof typeof form>(field: K, value: (typeof form)[K]) => setForm((prev) => ({ ...prev, [field]: value }));
  const metric = ACHIEVEMENT_METRICS[form.metric];
  const seasonal = "seasonal" in metric && metric.seasonal;
  const previewRank = form.mode === "auto" ? (tiers[tiers.length - 1]?.rank ?? "bronze") : form.rank;

  const addTier = () => {
    const used = new Set(tiers.map((tier) => tier.rank));
    const rank = ACHIEVEMENT_RANKS.find((candidate) => !used.has(candidate));
    if (!rank) return;
    setTiers((prev) => [...prev, { rank, threshold: "", points: String(RANK_POINTS[rank]) }]);
  };

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);

    const input = {
      ...(initialData ? {} : { key: form.key || undefined }),
      name: form.name,
      description: form.description,
      family: form.family,
      mode: form.mode,
      emblem: form.emblem,
      iconImage: form.iconImage,
      isHidden: form.isHidden,
      isStatus: form.isStatus,
      statusTone: form.isStatus ? form.statusTone : undefined,
      retired: form.retired,
      ...(form.mode === "auto"
        ? {
            metric: form.metric,
            tiers: tiers.map((tier) => ({ rank: tier.rank, threshold: Number(tier.threshold), points: tier.points === "" ? undefined : Number(tier.points) })),
            season: seasonal
              ? { month: Number(form.seasonMonth), fromDay: Number(form.seasonFrom), toDay: Number(form.seasonTo) }
              : undefined,
          }
        : { rank: form.rank, points: form.points === "" ? undefined : Number(form.points) }),
    };

    const result = initialData ? await updateAchievementAction(initialData.id, input) : await createAchievementAction(input);
    setIsSubmitting(false);
    if (!result.success) {
      setError(result.error);
      return;
    }
    router.push("/admin/achievements");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="grid max-w-4xl gap-8 lg:grid-cols-[1fr_200px]">
      <div className="space-y-6">
        {error && <div className="rounded-md bg-destructive/15 px-4 py-2 text-sm text-destructive">{error}</div>}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="name">Nom</Label>
            <Input id="name" value={form.name} onChange={(e) => set("name", e.target.value)} placeholder="Collectionneur" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="key">Clé</Label>
            <Input
              id="key"
              value={form.key}
              onChange={(e) => set("key", e.target.value)}
              placeholder={initialData ? "" : "facultative : manual.<id> sinon"}
              disabled={Boolean(initialData)}
              className="font-mono"
            />
            <p className="text-xs text-muted-foreground">Figée après la création : le code retrouve un succès par sa clé.</p>
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="description">Description</Label>
          <Textarea id="description" value={form.description} onChange={(e) => set("description", e.target.value)} required />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="family">Famille</Label>
            <select id="family" className={SELECT} value={form.family} onChange={(e) => set("family", e.target.value as AchievementFamily)}>
              {ACHIEVEMENT_FAMILY_KEYS.map((key) => (
                <option key={key} value={key}>
                  {ACHIEVEMENT_FAMILIES[key].label}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="emblem">Emblème</Label>
            <select id="emblem" className={SELECT} value={form.emblem} onChange={(e) => set("emblem", e.target.value)}>
              <option value="">(étoile par défaut)</option>
              {EMBLEM_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="space-y-2">
          <Label>Image (facultative, remplace l&apos;emblème)</Label>
          <AchievementIconUploader value={form.iconImage || undefined} onChange={(url) => set("iconImage", url || "")} />
        </div>

        <fieldset className="space-y-4 rounded-md border p-4">
          <legend className="px-1 text-sm font-medium">Comment se gagne-t-il ?</legend>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="radio" name="mode" checked={form.mode === "auto"} onChange={() => set("mode", "auto")} />
              Automatiquement, sur une mesure
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" name="mode" checked={form.mode === "manual"} onChange={() => set("mode", "manual")} />
              Accordé par l&apos;équipe
            </label>
          </div>

          {form.mode === "auto" ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="metric">Mesure</Label>
                <select id="metric" className={SELECT} value={form.metric} onChange={(e) => set("metric", e.target.value as AchievementMetric)}>
                  {ACHIEVEMENT_METRIC_KEYS.map((key) => (
                    <option key={key} value={key}>
                      {ACHIEVEMENT_METRICS[key].label}
                    </option>
                  ))}
                </select>
                {metric.kind === "completion" && (
                  <p className="text-xs text-muted-foreground">
                    Complétion : se gagne une fois par extension ou par gamme, d&apos;un coup. Un seul palier, seuil 1.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <Label>Paliers</Label>
                <ul className="space-y-2">
                  {tiers.map((tier, index) => (
                    <li key={index} className="grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-2">
                      <select
                        className={SELECT}
                        value={tier.rank}
                        onChange={(e) => setTiers((prev) => prev.map((row, i) => (i === index ? { ...row, rank: e.target.value as AchievementRank } : row)))}
                        aria-label="Rang"
                      >
                        {ACHIEVEMENT_RANKS.map((rank) => (
                          <option key={rank} value={rank}>
                            {RANK_LABELS[rank]}
                          </option>
                        ))}
                      </select>
                      <Input
                        type="number"
                        min={1}
                        value={tier.threshold}
                        placeholder={`Seuil (${metric.unit})`}
                        aria-label="Seuil"
                        onChange={(e) => setTiers((prev) => prev.map((row, i) => (i === index ? { ...row, threshold: e.target.value } : row)))}
                      />
                      <Input
                        type="number"
                        min={0}
                        value={tier.points}
                        placeholder={`${RANK_POINTS[tier.rank]} pts`}
                        aria-label="Points"
                        onChange={(e) => setTiers((prev) => prev.map((row, i) => (i === index ? { ...row, points: e.target.value } : row)))}
                      />
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label="Retirer ce palier"
                        disabled={tiers.length === 1}
                        onClick={() => setTiers((prev) => prev.filter((_, i) => i !== index))}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
                <Button type="button" variant="outline" size="sm" onClick={addTier} disabled={tiers.length >= ACHIEVEMENT_RANKS.length}>
                  <Plus className="mr-1 size-4" /> Ajouter un palier
                </Button>
                <p className="text-xs text-muted-foreground">
                  Barème : bronze 5, argent 15, or 40, légendaire 100. Changer un barème ne réécrit pas les points déjà gagnés.
                </p>
              </div>

              {seasonal && (
                <div className="grid grid-cols-3 gap-2">
                  <div className="space-y-2">
                    <Label htmlFor="seasonMonth">Mois</Label>
                    <select id="seasonMonth" className={SELECT} value={form.seasonMonth} onChange={(e) => set("seasonMonth", e.target.value)}>
                      {MONTHS.map((month, index) => (
                        <option key={month} value={index + 1}>
                          {month}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="seasonFrom">Du</Label>
                    <Input id="seasonFrom" type="number" min={1} max={31} value={form.seasonFrom} onChange={(e) => set("seasonFrom", e.target.value)} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="seasonTo">Au</Label>
                    <Input id="seasonTo" type="number" min={1} max={31} value={form.seasonTo} onChange={(e) => set("seasonTo", e.target.value)} />
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="rank">Rang</Label>
                <select id="rank" className={SELECT} value={form.rank} onChange={(e) => set("rank", e.target.value as AchievementRank)}>
                  {ACHIEVEMENT_RANKS.map((rank) => (
                    <option key={rank} value={rank}>
                      {RANK_LABELS[rank]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="points">Points</Label>
                <Input
                  id="points"
                  type="number"
                  min={0}
                  value={form.isStatus ? "0" : form.points}
                  disabled={form.isStatus}
                  placeholder={`${RANK_POINTS[form.rank]} (barème)`}
                  onChange={(e) => set("points", e.target.value)}
                />
              </div>
            </div>
          )}
        </fieldset>

        <div className="space-y-3 rounded-md border p-4">
          <div className="flex items-start gap-3">
            <Checkbox id="isHidden" checked={form.isHidden} onCheckedChange={(checked) => set("isHidden", checked === true)} />
            <div className="space-y-1 leading-none">
              <Label htmlFor="isHidden">Succès caché</Label>
              <p className="text-sm text-muted-foreground">
                Montré au joueur comme « Succès secret », sans nom ni description, tant qu&apos;il ne l&apos;a pas. Invisible aux autres.
              </p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Checkbox id="retired" checked={form.retired} onCheckedChange={(checked) => set("retired", checked === true)} />
            <div className="space-y-1 leading-none">
              <Label htmlFor="retired">Retiré</Label>
              <p className="text-sm text-muted-foreground">Ne se gagne plus ; reste affiché chez ceux qui l&apos;ont.</p>
            </div>
          </div>
          <div className="flex items-start gap-3">
            <Checkbox id="isStatus" checked={form.isStatus} onCheckedChange={(checked) => set("isStatus", checked === true)} />
            <div className="space-y-1 leading-none">
              <Label htmlFor="isStatus">Statut</Label>
              <p className="text-sm text-muted-foreground">
                Affiché en badge à côté du pseudonyme. Ne rapporte pas de Renommée et n&apos;ouvre aucun droit.
              </p>
            </div>
          </div>
          {form.isStatus && (
            <div className="space-y-2">
              <Label htmlFor="statusTone">Teinte du badge</Label>
              <select id="statusTone" className={SELECT} value={form.statusTone} onChange={(e) => set("statusTone", e.target.value as StatusTone)}>
                {STATUS_TONE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <Button type="submit" disabled={isSubmitting}>
          {initialData ? "Mettre à jour" : "Créer le succès"}
        </Button>
      </div>

      <aside className="flex flex-col items-center gap-3 self-start rounded-[10px] border bg-card p-5 lg:sticky lg:top-20">
        <Medal
          rank={previewRank}
          color={form.family === "season" && Number(form.seasonMonth) === 12 ? "#a3202f" : ACHIEVEMENT_FAMILIES[form.family].color}
          emblem={form.emblem || undefined}
          iconImage={form.iconImage || undefined}
          icon={initialData?.icon}
          size={96}
        />
        <span className="text-center text-sm font-semibold">{form.name || "Aperçu"}</span>
        <div className="flex gap-1.5">
          {ACHIEVEMENT_RANKS.map((rank) => (
            <Medal
              key={rank}
              rank={rank}
              color={ACHIEVEMENT_FAMILIES[form.family].color}
              emblem={form.emblem || undefined}
              iconImage={form.iconImage || undefined}
              icon={initialData?.icon}
              size={26}
            />
          ))}
        </div>
      </aside>
    </form>
  );
}
