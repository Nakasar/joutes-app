"use client";

import { RPG_ATTRIBUTES, RPG_LEVELS } from "@/lib/constants/rpg-products.ts";
import type { CardAttributeValue } from "@/lib/db/cards.ts";

/** La saisie des infos de l'éditeur : une chaîne par attribut, telle que tapée. */
export type EditorInfoDraft = Record<string, string>;

const LIST_KEYS = new Set<string>([RPG_ATTRIBUTES.themes, RPG_ATTRIBUTES.authors]);
const NUMBER_KEYS = new Set<string>([
  RPG_ATTRIBUTES.sessionsMin,
  RPG_ATTRIBUTES.sessionsMax,
  RPG_ATTRIBUTES.hoursMin,
  RPG_ATTRIBUTES.hoursMax,
  RPG_ATTRIBUTES.playersMin,
  RPG_ATTRIBUTES.playersMax,
]);

const inputClass =
  "w-full px-3 py-2 border border-input rounded-lg focus:ring-2 focus:ring-ring focus:border-transparent";

/** Les attributs stockés -> la saisie. Les scénarios se tapent un par ligne. */
export function editorInfoDraft(attributes: Record<string, CardAttributeValue>, keys: readonly string[]): EditorInfoDraft {
  const draft: EditorInfoDraft = {};
  for (const key of keys) {
    const value = attributes[key];
    if (value === undefined || typeof value === "boolean") continue;
    draft[key] = Array.isArray(value)
      ? value.join(key === RPG_ATTRIBUTES.scenarios ? "\n" : ", ")
      : String(value);
  }
  return draft;
}

/** La saisie -> les attributs à enregistrer ; un champ vide n'est pas envoyé. */
export function editorInfoAttributes(draft: EditorInfoDraft): Record<string, CardAttributeValue> {
  const out: Record<string, CardAttributeValue> = {};
  for (const [key, raw] of Object.entries(draft)) {
    const value = raw.trim();
    if (!value) continue;
    if (NUMBER_KEYS.has(key)) {
      const parsed = Number(value.replace(",", "."));
      if (Number.isFinite(parsed) && parsed > 0) out[key] = parsed;
    } else if (key === RPG_ATTRIBUTES.scenarios) {
      const items = value.split("\n").map((item) => item.trim()).filter(Boolean);
      if (items.length > 0) out[key] = items;
    } else if (LIST_KEYS.has(key)) {
      const items = value.split(",").map((item) => item.trim()).filter(Boolean);
      if (items.length > 0) out[key] = items;
    } else {
      out[key] = value;
    }
  }
  return out;
}

/**
 * « Infos de l'éditeur » d'un livre de jeu de rôle (issue #457) : ce que la
 * fiche montre dans son bloc « À propos ». Le résumé pour le MJ reste plié
 * sur la fiche ; ici, l'admin le voit en clair.
 */
export default function ProductEditorInfoFields({
  draft,
  onChange,
}: {
  draft: EditorInfoDraft;
  onChange: (next: EditorInfoDraft) => void;
}) {
  const set = (key: string, value: string) => onChange({ ...draft, [key]: value });
  const value = (key: string) => draft[key] ?? "";

  const range = (label: string, minKey: string, maxKey: string, step = "1") => (
    <div>
      <span className="mb-1 block text-sm text-foreground">{label}</span>
      <div className="flex items-center gap-2">
        <input
          type="number"
          min={0}
          step={step}
          aria-label={`${label}, minimum`}
          value={value(minKey)}
          onChange={(e) => set(minKey, e.target.value)}
          className={inputClass}
        />
        <span className="text-muted-foreground">à</span>
        <input
          type="number"
          min={0}
          step={step}
          aria-label={`${label}, maximum`}
          value={value(maxKey)}
          onChange={(e) => set(maxKey, e.target.value)}
          className={inputClass}
        />
      </div>
    </div>
  );

  return (
    <div className="space-y-3 rounded-lg border border-input p-4">
      <div>
        <p className="text-sm font-medium text-foreground">Infos de l&apos;éditeur</p>
        <p className="text-xs text-muted-foreground">
          Montrées sur la fiche, connecté ou non. Une seule borne suffit pour une valeur fixe.
        </p>
      </div>

      <div>
        <label htmlFor="editor-summary" className="mb-1 block text-sm text-foreground">
          Accroche
        </label>
        <textarea
          id="editor-summary"
          rows={4}
          maxLength={2000}
          value={value(RPG_ATTRIBUTES.summary)}
          onChange={(e) => set(RPG_ATTRIBUTES.summary, e.target.value)}
          className={inputClass}
        />
      </div>

      <div>
        <label htmlFor="editor-gm-summary" className="mb-1 block text-sm text-foreground">
          Résumé pour le MJ <span className="text-xs text-muted-foreground">(révèle l&apos;intrigue : plié sur la fiche)</span>
        </label>
        <textarea
          id="editor-gm-summary"
          rows={4}
          maxLength={2000}
          value={value(RPG_ATTRIBUTES.gmSummary)}
          onChange={(e) => set(RPG_ATTRIBUTES.gmSummary, e.target.value)}
          className={inputClass}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {range("Séances", RPG_ATTRIBUTES.sessionsMin, RPG_ATTRIBUTES.sessionsMax)}
        {range("Heures au total", RPG_ATTRIBUTES.hoursMin, RPG_ATTRIBUTES.hoursMax, "0.5")}
        {range("Joueurs", RPG_ATTRIBUTES.playersMin, RPG_ATTRIBUTES.playersMax)}
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor="editor-level" className="mb-1 block text-sm text-foreground">
            Niveau
          </label>
          <select
            id="editor-level"
            value={value(RPG_ATTRIBUTES.level)}
            onChange={(e) => set(RPG_ATTRIBUTES.level, e.target.value)}
            className={inputClass}
          >
            <option value="">—</option>
            {RPG_LEVELS.map((level) => (
              <option key={level} value={level}>
                {level}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="editor-era" className="mb-1 block text-sm text-foreground">
            Époque
          </label>
          <input
            id="editor-era"
            value={value(RPG_ATTRIBUTES.era)}
            onChange={(e) => set(RPG_ATTRIBUTES.era, e.target.value)}
            placeholder="Années 1920"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="editor-themes" className="mb-1 block text-sm text-foreground">
            Thèmes <span className="text-xs text-muted-foreground">(séparés par des virgules)</span>
          </label>
          <input
            id="editor-themes"
            value={value(RPG_ATTRIBUTES.themes)}
            onChange={(e) => set(RPG_ATTRIBUTES.themes, e.target.value)}
            placeholder="Enquête, Huis clos"
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="editor-authors" className="mb-1 block text-sm text-foreground">
            Auteurs <span className="text-xs text-muted-foreground">(séparés par des virgules)</span>
          </label>
          <input
            id="editor-authors"
            value={value(RPG_ATTRIBUTES.authors)}
            onChange={(e) => set(RPG_ATTRIBUTES.authors, e.target.value)}
            className={inputClass}
          />
        </div>
      </div>

      <div>
        <label htmlFor="editor-scenarios" className="mb-1 block text-sm text-foreground">
          Scénarios d&apos;un recueil <span className="text-xs text-muted-foreground">(un par ligne ; cochés un à un dans le suivi)</span>
        </label>
        <textarea
          id="editor-scenarios"
          rows={4}
          value={value(RPG_ATTRIBUTES.scenarios)}
          onChange={(e) => set(RPG_ATTRIBUTES.scenarios, e.target.value)}
          className={inputClass}
        />
      </div>
    </div>
  );
}
