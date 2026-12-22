"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Info, Loader2, Send, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import RichTextEditor from "@/components/rich-text/RichTextEditor";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { localeLabels, locales, type Locale } from "@/i18n/config";
import {
  ERRATA_TYPES,
  MESSAGE_MAX_LENGTH,
  PROPOSAL_POINTS,
  SOURCE_MAX_LENGTH,
  attributePath,
  diffProduct,
  type ErrataKind,
  type FieldValue,
  type ProductSnapshot,
} from "@/lib/contributions/proposals";
import {
  getCardProposalContext,
  getCardProposalForEdit,
  submitCardEdit,
  submitCardTranslation,
  updateCardProposal,
  type CardProposalContext,
  type CardProposalForEdit,
} from "@/app/[locale]/(app)/contributions/actions";
import { useFieldLabel } from "./FieldDiff";

export type CardProposalMode = "edit" | "translation";

type Loaded = { context?: CardProposalContext; edit?: CardProposalForEdit };

/** Charge la carte et les droits de son auteur, ou la proposition à corriger. */
function useCardProposal(open: boolean, gameSlug?: string, cardId?: string, proposalId?: string) {
  const request = open ? `${gameSlug ?? ""}|${cardId ?? ""}|${proposalId ?? ""}` : null;
  const [state, setState] = useState<{ request: string; loaded: Loaded | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!request) return;
    let cancelled = false;
    const settle = (loaded: Loaded | null, error: string | null) => {
      if (!cancelled) setState({ request, loaded, error });
    };
    const load = async () => {
      if (proposalId) {
        const result = await getCardProposalForEdit(proposalId);
        if (!result.success) settle(null, result.error);
        else settle({ context: result.value.context, edit: result.value }, null);
        return;
      }
      if (!gameSlug || !cardId) return;
      const result = await getCardProposalContext(gameSlug, cardId);
      if (!result.success) settle(null, result.error);
      else settle({ context: result.value }, null);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [request, gameSlug, cardId, proposalId]);

  const current = state && state.request === request ? state : null;
  return { loaded: current?.loaded ?? null, error: current?.error ?? null };
}

function asText(value: FieldValue | undefined): string {
  if (value === undefined) return "";
  return Array.isArray(value) ? value.join(", ") : String(value);
}

/** Relit un champ saisi dans la forme de sa valeur d'origine : liste, nombre ou texte. */
function parseLike(original: FieldValue | undefined, text: string): FieldValue {
  if (Array.isArray(original)) return text.split(",").map((item) => item.trim()).filter(Boolean);
  if (typeof original === "number") {
    const parsed = Number(text.replace(",", "."));
    return text.trim() !== "" && Number.isFinite(parsed) ? parsed : text.trim();
  }
  return text.trim();
}

function Footer({
  direct,
  points,
  locked,
  error,
  pending,
  disabled,
  submitLabel,
  onCancel,
  onSubmit,
}: {
  direct: boolean;
  points: number;
  locked: string[];
  error: string | null;
  pending: boolean;
  disabled: boolean;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: () => void;
}) {
  const t = useTranslations("Contributions.form");
  const label = useFieldLabel();
  return (
    <>
      {locked.length > 0 && (
        <div className="flex gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-[13px]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <p>{t("lockedFields", { fields: locked.map(label).join(", ") })}</p>
        </div>
      )}
      <div className="flex gap-2.5 rounded-lg border bg-secondary/40 px-3 py-2.5 text-[13px]">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p className="text-muted-foreground">
          {direct ? (
            <>
              <b className="font-medium text-foreground">{t("directTitle")}</b> {t("directText")}
            </>
          ) : (
            <>
              <b className="font-medium text-foreground">{t("reviewedTitle")}</b> {t("reviewedText")}
            </>
          )}{" "}
          <span className="font-mono text-amber-600 dark:text-amber-400">{t("pointsIfPublished", { points })}</span>
        </p>
      </div>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onCancel} disabled={pending}>
          {t("cancel")}
        </Button>
        <Button onClick={onSubmit} disabled={pending || disabled}>
          {pending ? <Loader2 className="animate-spin" /> : <Send />}
          {submitLabel}
        </Button>
      </div>
    </>
  );
}

function SourceFields({
  source,
  message,
  onSource,
  onMessage,
  optionalSource = false,
}: {
  source: string;
  message: string;
  onSource: (value: string) => void;
  onMessage: (value: string) => void;
  optionalSource?: boolean;
}) {
  const t = useTranslations("Contributions.form");
  const tc = useTranslations("Contributions.card");
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="card-proposal-source">
          {t("source")} <span className="font-normal text-muted-foreground">· {optionalSource ? t("optional") : t("required")}</span>
        </Label>
        <Input
          id="card-proposal-source"
          value={source}
          maxLength={SOURCE_MAX_LENGTH}
          placeholder={tc("sourcePlaceholder")}
          onChange={(event) => onSource(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="card-proposal-message">
          {t("message")} <span className="font-normal text-muted-foreground">· {t("optional")}</span>
        </Label>
        <Textarea
          id="card-proposal-message"
          value={message}
          rows={2}
          maxLength={MESSAGE_MAX_LENGTH}
          placeholder={t("messagePlaceholder")}
          onChange={(event) => onMessage(event.target.value)}
        />
      </div>
    </>
  );
}

type Done = { status: "published" | "pending"; points: number };

function useSubmitToasts() {
  const t = useTranslations("Contributions.form");
  return (result: { status: string; points: number }) => {
    if (result.status === "published") {
      toast.success(t("publishedDirect"), {
        description: result.points > 0 ? t("pointsEarned", { points: result.points }) : undefined,
      });
    } else {
      toast.success(t("sent"), { description: t("sentDescription") });
    }
  };
}

/** Corriger une carte : nom, texte, propriétés. Chaque champ changé montre sa valeur actuelle. */
function CardEditForm({
  context,
  initial,
  initialSource = "",
  initialMessage = "",
  proposalId,
  onCancel,
  onDone,
}: {
  context: CardProposalContext;
  initial?: ProductSnapshot;
  initialSource?: string;
  initialMessage?: string;
  proposalId?: string;
  onCancel: () => void;
  onDone: (done: Done) => void;
}) {
  const t = useTranslations("Contributions");
  const label = useFieldLabel();
  const notify = useSubmitToasts();
  const base = context.card.snapshot;
  const start = initial ?? base;
  const [name, setName] = useState(start.name);
  const [text, setText] = useState(start.text ?? "");
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.keys(base.attributes).map((key) => [key, asText(start.attributes[key])]))
  );
  const [source, setSource] = useState(initialSource);
  const [message, setMessage] = useState(initialMessage);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const snapshot = useMemo<ProductSnapshot>(
    () => ({
      name,
      kind: "",
      text,
      attributes: Object.fromEntries(Object.keys(base.attributes).map((key) => [key, parseLike(base.attributes[key], values[key] ?? "")])),
    }),
    [name, text, values, base.attributes]
  );
  const changes = useMemo(() => diffProduct(base, snapshot), [base, snapshot]);
  const changed = Object.keys(changes);
  const locked = context.locked.edit ?? [];

  const hint = (path: string) => {
    const change = changes[path];
    if (!change) return null;
    return (
      <p className="text-xs text-muted-foreground">
        {t("form.currently")} {change.before === null ? <i>{t("form.notSet")}</i> : <s>{asText(change.before)}</s>}
      </p>
    );
  };
  const highlight = (path: string) => path in changes && "border-primary ring-1 ring-primary/40";

  const submit = () => {
    setError(null);
    if (changed.length === 0) return setError(t("form.nothingChanged"));
    if (!source.trim()) return setError(t("form.sourceRequired"));
    startTransition(async () => {
      if (proposalId) {
        const result = await updateCardProposal(proposalId, { snapshot, source, message });
        if (!result.success) return setError(result.error);
        toast.success(t("form.resubmitted"));
        onDone({ status: "pending", points: 0 });
        return;
      }
      const result = await submitCardEdit({ gameId: context.game.id, cardId: context.card.id, snapshot, source, message });
      if (!result.success) return setError(result.error);
      notify(result.value);
      onDone({ status: result.value.status === "published" ? "published" : "pending", points: result.value.points });
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="card-name">{label("name")}</Label>
        <Input id="card-name" value={name} onChange={(event) => setName(event.target.value)} className={cn(highlight("name"))} disabled={locked.includes("name")} />
        {hint("name")}
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="card-text">{label("text")}</Label>
        <Textarea
          id="card-text"
          value={text}
          rows={5}
          onChange={(event) => setText(event.target.value)}
          className={cn("font-mono text-xs", highlight("text"))}
          disabled={locked.includes("text")}
        />
        {hint("text")}
      </div>
      {Object.keys(base.attributes).length > 0 && (
        <div className="flex flex-col gap-2">
          <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{t("card.attributesTitle")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {Object.keys(base.attributes).map((key) => {
              const path = attributePath(key);
              return (
                <div key={key} className="flex flex-col gap-1.5">
                  <Label htmlFor={`card-attr-${key}`}>
                    {label(path)}
                    {Array.isArray(base.attributes[key]) && <span className="font-normal text-muted-foreground"> · {t("form.commaSeparated")}</span>}
                  </Label>
                  <Input
                    id={`card-attr-${key}`}
                    value={values[key] ?? ""}
                    onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))}
                    className={cn(highlight(path))}
                    disabled={locked.includes(path)}
                  />
                  {hint(path)}
                </div>
              );
            })}
          </div>
        </div>
      )}
      <SourceFields source={source} message={message} onSource={setSource} onMessage={setMessage} />
      <Footer
        direct={context.direct && !proposalId}
        points={PROPOSAL_POINTS["card.edit"]}
        locked={locked}
        error={error}
        pending={pending}
        disabled={context.suspended}
        submitLabel={proposalId ? t("form.resubmit") : t("form.submitEdit", { count: changed.length })}
        onCancel={onCancel}
        onSubmit={submit}
      />
    </div>
  );
}

/** Traduire une carte : la langue, le nom et le texte, à côté du texte d'origine. */
function CardTranslationForm({
  context,
  initialLang,
  initial,
  initialSource = "",
  initialMessage = "",
  proposalId,
  onCancel,
  onDone,
}: {
  context: CardProposalContext;
  initialLang?: string;
  initial?: { name: string; text: string };
  initialSource?: string;
  initialMessage?: string;
  proposalId?: string;
  onCancel: () => void;
  onDone: (done: Done) => void;
}) {
  const t = useTranslations("Contributions");
  const locale = useLocale();
  const notify = useSubmitToasts();
  const firstLang = initialLang ?? (context.langs.includes(locale) ? locale : context.langs[0]);
  const [lang, setLang] = useState(firstLang ?? "");
  const current = context.card.translations[lang] ?? { name: "", text: "" };
  const [drafts, setDrafts] = useState<Record<string, { name: string; text: string }>>(() =>
    initial && firstLang ? { [firstLang]: initial } : {}
  );
  const draft = drafts[lang] ?? current;
  const setDraft = (next: Partial<{ name: string; text: string }>) => setDrafts((all) => ({ ...all, [lang]: { ...draft, ...next } }));
  const [source, setSource] = useState(initialSource);
  const [message, setMessage] = useState(initialMessage);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const mineOpen = !proposalId && context.mineOpen[`translation.${lang}`];
  const locked = context.locked[`translation.${lang}`] ?? [];
  const changed = draft.name.trim() !== current.name.trim() || draft.text.trim() !== current.text.trim();

  const submit = () => {
    setError(null);
    if (!changed) return setError(t("form.nothingChanged"));
    if (!source.trim()) return setError(t("form.sourceRequired"));
    startTransition(async () => {
      if (proposalId) {
        const result = await updateCardProposal(proposalId, { translation: draft, source, message });
        if (!result.success) return setError(result.error);
        toast.success(t("form.resubmitted"));
        onDone({ status: "pending", points: 0 });
        return;
      }
      const result = await submitCardTranslation({
        gameId: context.game.id,
        cardId: context.card.id,
        lang,
        name: draft.name,
        text: draft.text,
        source,
        message,
      });
      if (!result.success) return setError(result.error);
      notify(result.value);
      onDone({ status: result.value.status === "published" ? "published" : "pending", points: result.value.points });
    });
  };

  if (context.langs.length === 0) return <p className="text-sm text-muted-foreground">{t("card.noLanguage")}</p>;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="card-translation-lang">{t("card.lang")}</Label>
        <Select value={lang} onValueChange={setLang} disabled={Boolean(proposalId)}>
          <SelectTrigger id="card-translation-lang">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {context.langs.map((code) => (
              <SelectItem key={code} value={code}>
                {localeLabels[code as Locale] ?? code}
                {context.card.translations[code]?.name ? ` · ${t("card.alreadyTranslated")}` : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
        <p className="text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          {t("card.original", { lang: localeLabels[context.card.lang as Locale] ?? context.card.lang })}
        </p>
        <p className="font-medium">{context.card.snapshot.name}</p>
        {context.card.snapshot.text && <p className="mt-1 text-xs whitespace-pre-wrap text-muted-foreground">{context.card.snapshot.text}</p>}
      </div>
      {mineOpen ? (
        <p className="text-sm text-muted-foreground">{t("card.alreadyOpen")}</p>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="card-translation-name">{t("card.translatedName")}</Label>
            <Input
              id="card-translation-name"
              value={draft.name}
              maxLength={200}
              onChange={(event) => setDraft({ name: event.target.value })}
              disabled={locked.includes("name")}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="card-translation-text">{t("card.translatedText")}</Label>
            <Textarea
              id="card-translation-text"
              value={draft.text}
              rows={5}
              maxLength={5000}
              className="font-mono text-xs"
              onChange={(event) => setDraft({ text: event.target.value })}
              disabled={locked.includes("text")}
            />
          </div>
          <SourceFields source={source} message={message} onSource={setSource} onMessage={setMessage} />
          <Footer
            direct={context.direct && !proposalId}
            points={PROPOSAL_POINTS["card.translation"]}
            locked={locked}
            error={error}
            pending={pending}
            disabled={context.suspended}
            submitLabel={proposalId ? t("form.resubmit") : t("card.submitTranslation")}
            onCancel={onCancel}
            onSubmit={submit}
          />
        </>
      )}
    </div>
  );
}

/** Corriger un errata renvoyé par un relecteur : son type, sa langue, sa date et son contenu. */
function ErrataResubmitForm({
  edit,
  proposalId,
  onCancel,
  onDone,
}: {
  edit: CardProposalForEdit;
  proposalId: string;
  onCancel: () => void;
  onDone: (done: Done) => void;
}) {
  const t = useTranslations("Contributions");
  const label = useFieldLabel();
  const errata = edit.errata!;
  const [type, setType] = useState<ErrataKind>(errata.type);
  const [details, setDetails] = useState(errata.details);
  const [originalLang, setOriginalLang] = useState(errata.originalLang);
  const [errataDate, setErrataDate] = useState(errata.errataDate);
  const [source, setSource] = useState(errata.source ?? "");
  const [message, setMessage] = useState(edit.message ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = () => {
    setError(null);
    if (!details.trim()) return setError(t("card.detailsRequired"));
    startTransition(async () => {
      const result = await updateCardProposal(proposalId, {
        errata: { cardIds: errata.cardIds, type, details, originalLang, errataDate, source: source.trim() || undefined },
        source,
        message,
      });
      if (!result.success) return setError(result.error);
      toast.success(t("form.resubmitted"));
      onDone({ status: "pending", points: 0 });
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label>{label("errataType")}</Label>
          <Select value={type} onValueChange={(value) => setType(value as ErrataKind)}>
            <SelectTrigger aria-label={label("errataType")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ERRATA_TYPES.map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`errataTypes.${value}`)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label>{label("originalLang")}</Label>
          <Select value={originalLang} onValueChange={setOriginalLang}>
            <SelectTrigger aria-label={label("originalLang")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {locales.map((code) => (
                <SelectItem key={code} value={code}>
                  {localeLabels[code]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="errata-date">{label("errataDate")}</Label>
          <Input id="errata-date" type="date" value={errataDate} onChange={(event) => setErrataDate(event.target.value)} />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="errata-details">{label("details")}</Label>
        <RichTextEditor id="errata-details" variant="compact" value={details} onChange={setDetails} rows={5} />
      </div>
      <SourceFields source={source} message={message} onSource={setSource} onMessage={setMessage} optionalSource />
      <Footer
        direct={false}
        points={PROPOSAL_POINTS.errata}
        locked={[]}
        error={error}
        pending={pending}
        disabled={false}
        submitLabel={t("form.resubmit")}
        onCancel={onCancel}
        onSubmit={submit}
      />
    </div>
  );
}

/**
 * La fenêtre de proposition sur une carte. Trois usages : corriger la carte
 * (`mode="edit"`), la traduire (`mode="translation"`), reprendre une
 * proposition de carte, de traduction ou d'errata renvoyée (`proposalId`).
 */
export default function ProposeCardDialog({
  open,
  onOpenChange,
  gameSlug,
  cardId,
  mode = "edit",
  proposalId,
  onDone,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  gameSlug?: string;
  cardId?: string;
  mode?: CardProposalMode;
  proposalId?: string;
  onDone?: (done: Done) => void;
}) {
  const t = useTranslations("Contributions");
  const { loaded, error } = useCardProposal(open, gameSlug, cardId, proposalId);
  const kind = loaded?.edit?.kind ?? (mode === "translation" ? "card.translation" : "card.edit");
  const title = proposalId
    ? kind === "errata"
      ? t("card.errataResubmitTitle")
      : t("dialog.resubmitTitle")
    : kind === "card.translation"
      ? t("card.translateTitle")
      : t("card.editTitle");
  const description = proposalId
    ? t("dialog.resubmitDescription")
    : kind === "card.translation"
      ? t("card.translateDescription")
      : t("card.editDescription");
  const close = () => onOpenChange(false);
  const done = (result: Done) => {
    onOpenChange(false);
    onDone?.(result);
  };

  let body: React.ReactNode;
  if (error) {
    body = (
      <p role="alert" className="text-sm text-destructive">
        {error}
      </p>
    );
  } else if (!loaded) {
    body = (
      <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        {t("dialog.loading")}
      </div>
    );
  } else if (kind === "errata" && loaded.edit && proposalId) {
    body = <ErrataResubmitForm edit={loaded.edit} proposalId={proposalId} onCancel={close} onDone={done} />;
  } else if (!loaded.context) {
    body = null;
  } else if (kind === "card.translation") {
    body = (
      <CardTranslationForm
        context={loaded.context}
        initialLang={loaded.edit?.lang}
        initial={loaded.edit?.translation}
        initialSource={loaded.edit?.source}
        initialMessage={loaded.edit?.message}
        proposalId={proposalId}
        onCancel={close}
        onDone={done}
      />
    );
  } else if (!proposalId && loaded.context.mineOpen.edit) {
    body = <p className="text-sm text-muted-foreground">{t("card.alreadyOpen")}</p>;
  } else {
    body = (
      <CardEditForm
        context={loaded.context}
        initial={loaded.edit?.snapshot}
        initialSource={loaded.edit?.source}
        initialMessage={loaded.edit?.message}
        proposalId={proposalId}
        onCancel={close}
        onDone={done}
      />
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}
