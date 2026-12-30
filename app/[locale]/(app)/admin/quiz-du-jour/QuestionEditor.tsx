"use client";

import { useMemo, useState, useTransition } from "react";
import { nanoid } from "nanoid";
import { ArrowDown, ArrowUp, CalendarPlus, Check, Languages, Loader2, Plus, Save, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useRouter } from "@/i18n/navigation.ts";
import { locales, localeLabels, type Locale } from "@/i18n/config";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import RichTextEditor from "@/components/rich-text/RichTextEditor";
import CardsPicker from "@/components/CardsPicker";
import type { BoosterCard } from "@/lib/types/booster";
import type { DailyPart, DailyPartType, DailyQuestion, DailyTranslation } from "@/lib/daily-quiz/types";
import type { DailyQuestionInput } from "@/lib/daily-quiz/schema";
import { deleteQuestionAction, nextFreeDayAction, retireQuestionAction, saveQuestionAction, translateAction } from "./actions";
import RetireTodayButton from "./RetireTodayButton";

/**
 * L'éditeur d'une question du jour : la situation, ses sous-questions (six
 * formes de réponse), l'explication, puis les réglages (difficulté, Joutes
 * Expert, date) et les traductions, une langue par onglet.
 */

const TYPE_LABELS: Record<DailyPartType, string> = {
  single: "Un choix",
  multiple: "Plusieurs choix",
  boolean: "Oui / non",
  number: "Nombre",
  text: "Texte court",
  card: "Une carte",
};

const STATUS_LABELS: Record<DailyQuestion["status"], string> = {
  draft: "Brouillon",
  review: "À relire",
  ready: "Prête",
  retired: "Retirée",
};

export type EditorCard = { id: string; name: string; image: string };

type Translation = Omit<DailyTranslation, "updatedAt">;

export type EditorValue = Omit<DailyQuestionInput, "translations" | "parts"> & {
  parts: DailyPart[];
  translations: Translation[];
};

function toPickerCard(card: EditorCard): BoosterCard {
  return { id: card.id, name: card.name, image: card.image, setCode: "", collectorNumber: "" } as BoosterCard;
}

function newPart(type: DailyPartType = "single"): DailyPart {
  const base = { id: nanoid(10), type, prompt: "" } as DailyPart;
  return withType(base, type);
}

/** Change la forme d'une sous-question en gardant l'énoncé et ce qui reste valable. */
function withType(part: DailyPart, type: DailyPartType): DailyPart {
  const next: DailyPart = { id: part.id, type, prompt: part.prompt };
  if (type === "single" || type === "multiple") {
    next.options = part.options?.length ? part.options : [{ id: nanoid(8), text: "" }, { id: nanoid(8), text: "" }];
    next.correctOptionIds = (part.correctOptionIds ?? []).slice(0, type === "single" ? 1 : undefined);
  }
  if (type === "boolean") next.correctBoolean = part.correctBoolean ?? true;
  if (type === "number") next.correctNumber = part.correctNumber ?? 0;
  if (type === "text") next.correctText = part.correctText ?? "";
  if (type === "card") {
    next.cardIds = part.cardIds ?? [];
    next.correctCardIds = part.correctCardIds ?? [];
  }
  return next;
}

export default function QuestionEditor({
  questionId,
  initial,
  gameSlug,
  gameName,
  cards: initialCards,
  usedOn,
  live = false,
  answered = 0,
}: {
  questionId: string | null;
  initial: EditorValue;
  gameSlug: string;
  gameName: string;
  cards: Record<string, EditorCard>;
  usedOn?: string;
  /** Posée en ce moment comme question du jour. */
  live?: boolean;
  answered?: number;
}) {
  const router = useRouter();
  const [value, setValue] = useState<EditorValue>(initial);
  const [cards, setCards] = useState<Record<string, EditorCard>>(initialCards);
  const [tab, setTab] = useState<Locale>(initial.originalLang);
  const [pending, start] = useTransition();
  const [translating, setTranslating] = useState<Locale | null>(null);
  const [dirty, setDirty] = useState(false);

  const update = (patch: Partial<EditorValue>) => {
    setDirty(true);
    setValue((current) => ({ ...current, ...patch }));
  };
  const updatePart = (index: number, part: DailyPart) => update({ parts: value.parts.map((entry, i) => (i === index ? part : entry)) });
  const rememberCards = (list: BoosterCard[]) =>
    setCards((current) => ({ ...current, ...Object.fromEntries(list.map((card) => [card.id, { id: card.id, name: card.name, image: card.image }])) }));

  const translation = (lang: Locale) => value.translations.find((entry) => entry.lang === lang);
  const setTranslation = (lang: Locale, next: Translation | null) =>
    update({ translations: [...value.translations.filter((entry) => entry.lang !== lang), ...(next ? [next] : [])] });

  const otherLangs = useMemo(() => locales.filter((lang) => lang !== value.originalLang), [value.originalLang]);

  const save = (status?: DailyQuestion["status"]) =>
    start(async () => {
      const payload = { ...value, ...(status ? { status } : {}) } as DailyQuestionInput;
      const result = await saveQuestionAction(questionId, payload);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setDirty(false);
      if (status) setValue((current) => ({ ...current, status }));
      toast.success("Question enregistrée");
      if (!questionId) router.replace(`/admin/quiz-du-jour/${result.value.id}`);
      else router.refresh();
    });

  const translate = (lang: Locale) => {
    setTranslating(lang);
    start(async () => {
      const result = await translateAction(
        { gameId: value.gameId, title: value.title, situation: value.situation, explanation: value.explanation, parts: value.parts, originalLang: value.originalLang },
        lang
      );
      setTranslating(null);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      setTranslation(lang, result.value);
      toast.success(`Traduction ${localeLabels[lang]} proposée par l'IA : à relire, puis enregistrer`);
    });
  };

  const pickNextFreeDay = () =>
    start(async () => {
      const result = await nextFreeDayAction(value.gameId);
      if (result.success) update({ scheduledFor: result.value });
      else toast.error(result.error);
    });

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="flex min-w-0 flex-col gap-5">
        <div className="flex flex-wrap gap-1 border-b" role="tablist" aria-label="Langues">
          {[value.originalLang, ...otherLangs].map((lang) => {
            const entry = translation(lang);
            const isOriginal = lang === value.originalLang;
            return (
              <button
                key={lang}
                type="button"
                role="tab"
                aria-selected={tab === lang}
                onClick={() => setTab(lang)}
                className={
                  "-mb-px flex flex-wrap items-center gap-1.5 border-b-2 px-3 py-2 text-sm " +
                  (tab === lang ? "border-primary font-semibold" : "border-transparent text-muted-foreground hover:text-foreground")
                }
              >
                {localeLabels[lang]}
                {isOriginal ? (
                  <Badge variant="secondary">VO</Badge>
                ) : entry ? (
                  entry.status === "ai" ? (
                    <Badge className="bg-amber-500 text-white">IA</Badge>
                  ) : (
                    <Check className="size-3.5 text-emerald-600" />
                  )
                ) : (
                  <span className="text-xs text-muted-foreground">—</span>
                )}
              </button>
            );
          })}
        </div>

        {tab === value.originalLang ? (
          <>
            <Field label="Titre (court, pour les listes et les notifications)">
              <Input value={value.title} maxLength={200} onChange={(event) => update({ title: event.target.value })} />
            </Field>
            <Field label="Situation" hint="Ce que voit le joueur avant de répondre. Les noms de cartes entre crochets [Nom] sont reconnus.">
              <RichTextEditor value={value.situation} onChange={(situation) => update({ situation })} variant="compact" rows={6} gameSlug={gameSlug} />
            </Field>

            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Questions</h3>
                <span className="text-xs text-muted-foreground">La situation est trouvée si toutes les réponses sont justes.</span>
              </div>
              {usedOn && (
                <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
                  Déjà posée : les sous-questions et leurs propositions ne s&apos;ajoutent, ne se retirent et ne se déplacent plus. Corriger une bonne réponse
                  recorrige toutes les réponses des joueurs, et ceux dont le résultat change sont prévenus.
                </p>
              )}
              {value.parts.map((part, index) => (
                <PartEditor
                  key={part.id}
                  part={part}
                  index={index}
                  count={value.parts.length}
                  locked={!!usedOn}
                  gameSlug={gameSlug}
                  cards={cards}
                  onCards={rememberCards}
                  onChange={(next) => updatePart(index, next)}
                  onRemove={() => update({ parts: value.parts.filter((_, i) => i !== index) })}
                  onMove={(delta) => {
                    const parts = [...value.parts];
                    const [moved] = parts.splice(index, 1);
                    parts.splice(index + delta, 0, moved);
                    update({ parts });
                  }}
                />
              ))}
              {value.parts.length < 6 && !usedOn && (
                <Button type="button" variant="outline" className="w-fit" onClick={() => update({ parts: [...value.parts, newPart()] })}>
                  <Plus />
                  Ajouter une question à cette situation
                </Button>
              )}
            </div>

            <Field label="Explication" hint="Montrée après la réponse. Citez les règles.">
              <RichTextEditor value={value.explanation} onChange={(explanation) => update({ explanation })} variant="compact" rows={6} gameSlug={gameSlug} />
            </Field>
            <Field label="Règles citées" hint="Séparées par des virgules : CR 466.2, TR 602.1">
              <Input
                value={value.ruleRefs.join(", ")}
                onChange={(event) =>
                  update({
                    ruleRefs: event.target.value
                      .split(",")
                      .map((ref) => ref.trim())
                      .filter(Boolean),
                  })
                }
              />
            </Field>
          </>
        ) : (
          <TranslationEditor
            lang={tab}
            value={value}
            translation={translation(tab) ?? null}
            translating={translating === tab}
            onTranslate={() => translate(tab)}
            onChange={(next) => setTranslation(tab, next)}
          />
        )}
      </div>

      <aside className="flex flex-col gap-4 lg:sticky lg:top-[calc(var(--nav-top)+1rem)] lg:self-start">
        <div className="flex flex-col gap-3 rounded-2xl border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">{gameName}</span>
            <Badge variant="outline">{STATUS_LABELS[value.status as DailyQuestion["status"]]}</Badge>
          </div>
          <Field label="Langue d'origine (VO)">
            <select
              className="h-9 rounded-md border bg-background px-2 text-sm"
              value={value.originalLang}
              onChange={(event) => {
                const lang = event.target.value as Locale;
                update({ originalLang: lang, translations: value.translations.filter((entry) => entry.lang !== lang) });
                setTab(lang);
              }}
            >
              {locales.map((lang) => (
                <option key={lang} value={lang}>
                  {localeLabels[lang]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Difficulté">
            <div className="flex flex-wrap gap-1">
              {([1, 2, 3] as const).map((level) => (
                <Button key={level} type="button" size="sm" variant={value.difficulty === level ? "default" : "outline"} onClick={() => update({ difficulty: level })}>
                  {level === 1 ? "Facile" : level === 2 ? "Moyenne" : "Difficile"}
                </Button>
              ))}
            </div>
          </Field>
          <label className="flex items-start gap-2 text-sm">
            <Checkbox checked={value.expertOnly} disabled={!!usedOn} onCheckedChange={(checked) => update({ expertOnly: checked === true })} />
            <span>
              Réservée à Joutes Expert
              <span className="block text-xs text-muted-foreground">
                {usedOn
                  ? "Déjà posée : ne change plus, pour ne pas retirer leur réponse à ceux qui y ont joué."
                  : "Posée en question bonus aux abonnés Expert, et visible d'eux seuls dans les archives."}
              </span>
            </span>
          </label>
          <Field label="Jour" hint={usedOn ? `Déjà posée le ${usedOn} : la date ne compte plus.` : "Vide : au prochain jour libre, dans l'ordre d'arrivée."}>
            <div className="flex flex-wrap gap-2">
              <Input type="date" className="w-40" value={value.scheduledFor ?? ""} disabled={!!usedOn} onChange={(event) => update({ scheduledFor: event.target.value })} />
              <Button type="button" size="sm" variant="outline" disabled={!!usedOn || pending} onClick={pickNextFreeDay}>
                <CalendarPlus />
                Prochain jour libre
              </Button>
            </div>
          </Field>
        </div>

        <div className="flex flex-col gap-2 rounded-2xl border bg-card p-4">
          <Button onClick={() => save()} disabled={pending}>
            {pending ? <Loader2 className="animate-spin" /> : <Save />}
            Enregistrer{dirty ? " *" : ""}
          </Button>
          {value.status !== "ready" && (
            <Button variant="outline" onClick={() => save("ready")} disabled={pending}>
              <Check />
              Relue : marquer prête
            </Button>
          )}
          {value.status === "ready" && !usedOn && (
            <Button variant="outline" onClick={() => save("review")} disabled={pending}>
              Repasser à relire
            </Button>
          )}
          {questionId && live && (
            <>
              <RetireTodayButton questionId={questionId} answered={answered} onRetired={() => setValue((current) => ({ ...current, status: "retired" }))} />
              <p className="text-xs text-muted-foreground">C&apos;est la question du jour : la retirer annule les réponses et en pose une autre.</p>
            </>
          )}
          {questionId && !live && value.status !== "retired" && (
            <Button
              variant="ghost"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const result = await retireQuestionAction(questionId);
                  if (result.success) {
                    setValue((current) => ({ ...current, status: "retired" }));
                    toast.success(result.value);
                  } else toast.error(result.error);
                })
              }
            >
              Retirer
            </Button>
          )}
          {questionId && !usedOn && (
            <Button
              variant="ghost"
              className="text-destructive"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  if (!window.confirm("Supprimer définitivement cette question ?")) return;
                  const result = await deleteQuestionAction(questionId);
                  if (result.success) router.replace(`/admin/quiz-du-jour?jeu=${gameSlug}`);
                  else toast.error(result.error);
                })
              }
            >
              <Trash2 />
              Supprimer
            </Button>
          )}
          {value.translations.some((entry) => entry.status === "ai") && (
            <p className="text-xs text-amber-700 dark:text-amber-400">
              Traductions IA à relire : {value.translations.filter((entry) => entry.status === "ai").map((entry) => entry.lang.toUpperCase()).join(", ")}. Elles sont servies en attendant, marquées « traduction automatique ».
            </p>
          )}
        </div>
      </aside>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label>{label}</Label>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

function PartEditor({
  part,
  index,
  count,
  locked,
  gameSlug,
  cards,
  onCards,
  onChange,
  onRemove,
  onMove,
}: {
  part: DailyPart;
  index: number;
  count: number;
  /** Question déjà posée : la structure ne bouge plus, seules les réponses et les textes se corrigent. */
  locked: boolean;
  gameSlug: string;
  cards: Record<string, EditorCard>;
  onCards: (cards: BoosterCard[]) => void;
  onChange: (part: DailyPart) => void;
  onRemove: () => void;
  onMove: (delta: number) => void;
}) {
  const options = part.options ?? [];
  const correct = new Set(part.correctOptionIds ?? []);
  const toggleCorrect = (id: string) => {
    if (part.type === "single") onChange({ ...part, correctOptionIds: [id] });
    else onChange({ ...part, correctOptionIds: correct.has(id) ? [...correct].filter((entry) => entry !== id) : [...correct, id] });
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs text-muted-foreground">Q{index + 1}</span>
        <div className="flex flex-wrap gap-1">
          {(Object.keys(TYPE_LABELS) as DailyPartType[]).map((type) => (
            <Button key={type} type="button" size="sm" variant={part.type === type ? "default" : "outline"} disabled={locked && part.type !== type} onClick={() => onChange(withType(part, type))}>
              {TYPE_LABELS[type]}
            </Button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap gap-1">
          <Button type="button" size="icon" variant="ghost" disabled={locked || index === 0} onClick={() => onMove(-1)} aria-label="Monter">
            <ArrowUp />
          </Button>
          <Button type="button" size="icon" variant="ghost" disabled={locked || index === count - 1} onClick={() => onMove(1)} aria-label="Descendre">
            <ArrowDown />
          </Button>
          <Button type="button" size="icon" variant="ghost" disabled={locked || count === 1} onClick={onRemove} aria-label="Retirer la question">
            <Trash2 />
          </Button>
        </div>
      </div>
      <Textarea aria-label="La question posée" value={part.prompt} rows={2} placeholder="La question posée" onChange={(event) => onChange({ ...part, prompt: event.target.value })} />

      {(part.type === "single" || part.type === "multiple") && (
        <div className="flex flex-col gap-2">
          <span className="text-xs text-muted-foreground">Cochez {part.type === "single" ? "la bonne réponse" : "les bonnes réponses"}.</span>
          {options.map((option) => (
            <div key={option.id} className="flex items-center gap-2">
              <Checkbox checked={correct.has(option.id)} onCheckedChange={() => toggleCorrect(option.id)} aria-label="Bonne réponse" />
              <Input aria-label="Texte de la réponse" value={option.text} onChange={(event) => onChange({ ...part, options: options.map((entry) => (entry.id === option.id ? { ...entry, text: event.target.value } : entry)) })} />
              <Button
                type="button"
                size="icon"
                variant="ghost"
                disabled={locked || options.length <= 2}
                onClick={() => onChange({ ...part, options: options.filter((entry) => entry.id !== option.id), correctOptionIds: [...correct].filter((id) => id !== option.id) })}
                aria-label="Retirer la proposition"
              >
                <Trash2 />
              </Button>
            </div>
          ))}
          {options.length < 12 && !locked && (
            <Button type="button" size="sm" variant="outline" className="w-fit" onClick={() => onChange({ ...part, options: [...options, { id: nanoid(8), text: "" }] })}>
              <Plus />
              Proposition
            </Button>
          )}
        </div>
      )}
      {part.type === "boolean" && (
        <div className="flex flex-wrap gap-2">
          <span className="self-center text-sm text-muted-foreground">Bonne réponse :</span>
          <Button type="button" size="sm" variant={part.correctBoolean ? "default" : "outline"} onClick={() => onChange({ ...part, correctBoolean: true })}>
            Oui
          </Button>
          <Button type="button" size="sm" variant={part.correctBoolean === false ? "default" : "outline"} onClick={() => onChange({ ...part, correctBoolean: false })}>
            Non
          </Button>
        </div>
      )}
      {part.type === "number" && (
        <Field label="Bonne réponse">
          <Input type="number" className="w-32" value={part.correctNumber ?? ""} onChange={(event) => onChange({ ...part, correctNumber: event.target.value === "" ? undefined : Number(event.target.value) })} />
        </Field>
      )}
      {part.type === "text" && (
        <Field label="Bonne réponse" hint="Plusieurs orthographes admises, séparées par « | ». Casse et accents ignorés.">
          <Input value={part.correctText ?? ""} onChange={(event) => onChange({ ...part, correctText: event.target.value })} />
        </Field>
      )}
      {part.type === "card" && (
        <div className="grid gap-3">
          <Field label="Cartes proposées" hint="Vide : le joueur cherche dans tout le catalogue du jeu.">
            <CardsPicker
              gameSlugOrId={gameSlug}
              selectedCards={(part.cardIds ?? []).map((id) => toPickerCard(cards[id] ?? { id, name: id, image: "" }))}
              onChange={(list) => {
                onCards(list);
                onChange({ ...part, cardIds: list.map((card) => card.id), correctCardIds: (part.correctCardIds ?? []).filter((id) => list.some((card) => card.id === id) || !list.length) });
              }}
              maxCards={30}
            />
          </Field>
          <Field label="Bonne carte" hint="Toutes les impressions du même nom seront acceptées.">
            {(part.cardIds ?? []).length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {(part.cardIds ?? []).map((id) => (
                  <Button key={id} type="button" size="sm" variant={part.correctCardIds?.includes(id) ? "default" : "outline"} onClick={() => onChange({ ...part, correctCardIds: [id] })}>
                    {cards[id]?.name ?? id}
                  </Button>
                ))}
              </div>
            ) : (
              <CardsPicker
                gameSlugOrId={gameSlug}
                selectedCards={(part.correctCardIds ?? []).slice(0, 1).map((id) => toPickerCard(cards[id] ?? { id, name: id, image: "" }))}
                onChange={(list) => {
                  onCards(list);
                  onChange({ ...part, correctCardIds: list.slice(0, 1).map((card) => card.id) });
                }}
                maxCards={1}
              />
            )}
          </Field>
        </div>
      )}
    </div>
  );
}

function TranslationEditor({
  lang,
  value,
  translation,
  translating,
  onTranslate,
  onChange,
}: {
  lang: Locale;
  value: EditorValue;
  translation: Translation | null;
  translating: boolean;
  onTranslate: () => void;
  onChange: (next: Translation | null) => void;
}) {
  const current: Translation = translation ?? { lang, status: "reviewed", title: "", situation: "", explanation: "", parts: {} };
  const set = (patch: Partial<Translation>) => onChange({ ...current, ...patch });
  const setPart = (partId: string, patch: Translation["parts"][string]) => set({ parts: { ...current.parts, [partId]: { ...current.parts[partId], ...patch } } });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/40 p-3 text-sm">
        <Languages className="size-4" />
        <span className="flex-1">
          {translation
            ? translation.status === "ai"
              ? "Traduction proposée par l'IA, pas encore relue."
              : "Traduction relue."
            : `Pas de traduction en ${localeLabels[lang]} : les joueurs voient la VO.`}
        </span>
        <Button type="button" size="sm" variant="outline" onClick={onTranslate} disabled={translating}>
          {translating ? <Loader2 className="animate-spin" /> : <Sparkles />}
          {translation ? "Retraduire par IA" : "Traduire par IA"}
        </Button>
        {translation?.status === "ai" && (
          <Button type="button" size="sm" onClick={() => set({ status: "reviewed" })}>
            <Check />
            Marquer relue
          </Button>
        )}
        {translation && (
          <Button type="button" size="sm" variant="ghost" onClick={() => onChange(null)}>
            Supprimer
          </Button>
        )}
      </div>
      <Pair original={value.title}>
        <Input aria-label="Titre traduit" value={current.title} onChange={(event) => set({ title: event.target.value })} />
      </Pair>
      <Pair original={value.situation} long>
        <Textarea aria-label="Situation traduite" rows={6} value={current.situation} onChange={(event) => set({ situation: event.target.value })} />
      </Pair>
      {value.parts.map((part, index) => (
        <div key={part.id} className="flex flex-col gap-2 rounded-xl border p-3">
          <span className="font-mono text-xs text-muted-foreground">Q{index + 1}</span>
          <Pair original={part.prompt}>
            <Textarea aria-label={`Question ${index + 1} traduite`} rows={2} value={current.parts[part.id]?.prompt ?? ""} onChange={(event) => setPart(part.id, { prompt: event.target.value })} />
          </Pair>
          {part.options?.map((option) => (
            <Pair key={option.id} original={option.text}>
              <Input aria-label={`Traduction de « ${option.text} »`}
                value={current.parts[part.id]?.options?.[option.id] ?? ""}
                onChange={(event) => setPart(part.id, { options: { ...current.parts[part.id]?.options, [option.id]: event.target.value } })}
              />
            </Pair>
          ))}
          {part.type === "text" && (
            <Pair original={part.correctText ?? ""}>
              <Input aria-label="Réponse attendue traduite" value={current.parts[part.id]?.correctText ?? ""} onChange={(event) => setPart(part.id, { correctText: event.target.value })} />
            </Pair>
          )}
        </div>
      ))}
      <Pair original={value.explanation} long>
        <Textarea aria-label="Explication traduite" rows={6} value={current.explanation} onChange={(event) => set({ explanation: event.target.value })} />
      </Pair>
    </div>
  );
}

function Pair({ original, long, children }: { original: string; long?: boolean; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 md:grid-cols-2">
      <div className={"rounded-md bg-muted/50 px-3 py-2 text-sm whitespace-pre-line text-muted-foreground " + (long ? "max-h-48 overflow-y-auto" : "")}>{original || "—"}</div>
      {children}
    </div>
  );
}
