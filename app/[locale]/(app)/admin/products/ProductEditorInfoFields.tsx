"use client";

import { RPG_ATTRIBUTES, RPG_LEVELS } from "@/lib/constants/rpg-products.ts";
import type { EditorInfoDraft } from "@/lib/products/editor-info-form.ts";
import RichTextEditor from "@/components/rich-text/RichTextEditor";

export { editorInfoAttributes, editorInfoDraft, type EditorInfoDraft } from "@/lib/products/editor-info-form.ts";

const inputClass =
  "w-full px-3 py-2 border border-input rounded-lg focus:ring-2 focus:ring-ring focus:border-transparent";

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
        <RichTextEditor
          id="editor-summary"
          variant="compact"
          rows={4}
          maxLength={2000}
          value={value(RPG_ATTRIBUTES.summary)}
          onChange={(text) => set(RPG_ATTRIBUTES.summary, text)}
        />
      </div>

      <div>
        <label htmlFor="editor-gm-summary" className="mb-1 block text-sm text-foreground">
          Résumé pour le MJ <span className="text-xs text-muted-foreground">(révèle l&apos;intrigue : plié sur la fiche)</span>
        </label>
        <RichTextEditor
          id="editor-gm-summary"
          variant="compact"
          rows={4}
          maxLength={2000}
          value={value(RPG_ATTRIBUTES.gmSummary)}
          onChange={(text) => set(RPG_ATTRIBUTES.gmSummary, text)}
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
