"use client";

import { useMemo, useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ImagePlus, Info, Loader2, PackagePlus, Send, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { PRODUCT_KIND_KEYS } from "@/lib/constants/product-kinds";
import {
  MESSAGE_MAX_LENGTH,
  PROPOSAL_POINTS,
  SOURCE_MAX_LENGTH,
  attributePath,
  diffProduct,
  editKindOf,
  type FieldValue,
  type ProductSnapshot,
} from "@/lib/contributions/proposals";
import { fromInput, toInput, type ProposalField } from "@/lib/contributions/product-fields";
import {
  submitProductProposal,
  updateProductProposal,
  type ProposalContext,
} from "@/app/[locale]/(app)/contributions/actions";
import { useFieldLabel } from "./FieldDiff";

type Mode = "edit" | "create" | "resubmit";

export type ProposalFormDone = { status: "pending" | "published"; points: number };

const EMPTY: ProductSnapshot = { name: "", kind: "book", attributes: {} };

/**
 * Le formulaire de proposition d'une fiche de produit : corriger une fiche,
 * en proposer une nouvelle, ou reprendre une proposition renvoyée par un
 * relecteur. Chaque champ changé montre sa valeur actuelle ; la source est
 * obligatoire, le message aux relecteurs facultatif.
 */
export default function ProductProposalForm({
  context,
  mode,
  proposalId,
  initial,
  initialSource = "",
  initialMessage = "",
  barcode,
  onDone,
  onCancel,
}: {
  context: ProposalContext;
  mode: Mode;
  /** La proposition reprise, en mode `resubmit`. */
  proposalId?: string;
  /** La fiche proposée de départ : la proposition reprise, sinon la fiche actuelle. */
  initial?: ProductSnapshot;
  initialSource?: string;
  initialMessage?: string;
  /** Le code-barres scanné d'un produit inconnu. */
  barcode?: { code: string; attribute: "isbn" | "ean" };
  onDone: (done: ProposalFormDone) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("Contributions.form");
  const tKinds = useTranslations("Contributions.kinds");
  const label = useFieldLabel();
  const [pending, startTransition] = useTransition();

  const base = context.product?.snapshot ?? null;
  const start = useMemo<ProductSnapshot>(() => {
    if (initial) return initial;
    if (base) return base;
    return {
      ...EMPTY,
      kind: context.game.profile === "books" ? "book" : "box",
      attributes: barcode ? { [barcode.attribute]: barcode.code } : {},
    };
  }, [initial, base, barcode, context.game.profile]);

  const [name, setName] = useState(start.name);
  const [kind, setKind] = useState(start.kind);
  const [setCode, setSetCode] = useState(start.setCode ?? "");
  const [image, setImage] = useState(start.image ?? "");
  const [values, setValues] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(context.fields.map((field) => [field.key, toInput(start.attributes[field.key])]))
  );
  const [source, setSource] = useState(initialSource);
  const [message, setMessage] = useState(initialMessage);
  const [addToCollection, setAddToCollection] = useState(Boolean(barcode));
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const snapshot = useMemo<ProductSnapshot>(() => {
    // Les attributs que le formulaire ne montre pas restent tels qu'ils sont.
    const attributes: Record<string, FieldValue> = { ...start.attributes };
    for (const field of context.fields) {
      const value = fromInput(field.type === "text" ? "string" : field.type, values[field.key] ?? "");
      if (value === null) delete attributes[field.key];
      else attributes[field.key] = value;
    }
    return { name, kind, setCode: setCode || undefined, image: image || undefined, attributes };
  }, [start.attributes, context.fields, values, name, kind, setCode, image]);

  const changes = useMemo(() => diffProduct(base, snapshot), [base, snapshot]);
  const changedPaths = Object.keys(changes);
  const isCreate = mode === "create" || (mode === "resubmit" && !context.product);
  const points = isCreate ? PROPOSAL_POINTS["product.create"] : changedPaths.length > 0 ? PROPOSAL_POINTS[editKindOf(changes)] : 0;
  const locked = changedPaths.filter((path) => context.lockedPaths.includes(path));

  const handleUpload = async (file: File) => {
    setUploading(true);
    setError(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/contributions/upload", { method: "POST", body });
      const data = (await response.json().catch(() => null)) as { url?: string; error?: string } | null;
      if (!response.ok || !data?.url) throw new Error(data?.error || t("uploadFailed"));
      setImage(data.url);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("uploadFailed"));
    } finally {
      setUploading(false);
    }
  };

  const submit = () => {
    setError(null);
    if (!isCreate && changedPaths.length === 0) {
      setError(t("nothingChanged"));
      return;
    }
    if (!source.trim()) {
      setError(t("sourceRequired"));
      return;
    }
    startTransition(async () => {
      if (mode === "resubmit" && proposalId) {
        const result = await updateProductProposal(proposalId, { snapshot, source, message });
        if (!result.success) {
          setError(result.error);
          return;
        }
        toast.success(t("resubmitted"));
        onDone({ status: "pending", points: 0 });
        return;
      }
      const result = await submitProductProposal({
        gameId: context.game.id,
        productId: context.product?.id,
        snapshot,
        source,
        message,
        addToCollection: isCreate ? addToCollection : undefined,
      });
      if (!result.success) {
        setError(result.error);
        return;
      }
      if (result.value.status === "published") {
        toast.success(t("publishedDirect"), {
          description: result.value.points > 0 ? t("pointsEarned", { points: result.value.points }) : undefined,
        });
      } else {
        toast.success(t("sent"), { description: t("sentDescription") });
      }
      onDone({ status: result.value.status === "published" ? "published" : "pending", points: result.value.points });
    });
  };

  const currentValue = (path: string): string | null => {
    const change = changes[path];
    if (!change || isCreate) return null;
    const before = change.before;
    if (before === null) return "";
    return Array.isArray(before) ? before.join(", ") : String(before);
  };

  const changedHint = (path: string, points?: number) => {
    const was = currentValue(path);
    if (was === null) return null;
    return (
      <p className="text-xs text-muted-foreground">
        {t("currently")} {was ? <s>{was}</s> : <i>{t("notSet")}</i>}
        {points !== undefined && <span className="ml-1.5 font-mono text-amber-600 dark:text-amber-400">+{points}</span>}
      </p>
    );
  };

  const highlight = (path: string) => !isCreate && path in changes && "border-primary ring-1 ring-primary/40";

  const renderField = (field: ProposalField) => {
    const path = attributePath(field.key);
    const id = `proposal-${field.key}`;
    const value = values[field.key] ?? "";
    const set = (next: string | boolean) => setValues((current) => ({ ...current, [field.key]: next }));
    if (field.type === "boolean") {
      return (
        <label key={field.key} className="flex items-center gap-2 text-sm sm:col-span-2">
          <Switch checked={value === true} onCheckedChange={(checked) => set(checked)} />
          {label(path)}
        </label>
      );
    }
    if (field.type === "text") {
      return (
        <div key={field.key} className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor={id}>{label(path)}</Label>
          <Textarea id={id} value={String(value)} rows={3} onChange={(event) => set(event.target.value)} className={cn(highlight(path))} />
          {changedHint(path)}
        </div>
      );
    }
    const listId = field.suggestions?.length ? `${id}-suggestions` : undefined;
    return (
      <div key={field.key} className="flex flex-col gap-1.5">
        <Label htmlFor={id}>
          {label(path)}
          {field.type === "list" && <span className="font-normal text-muted-foreground"> · {t("commaSeparated")}</span>}
        </Label>
        <Input
          id={id}
          value={String(value)}
          inputMode={field.type === "number" || field.barcode ? "numeric" : undefined}
          list={listId}
          onChange={(event) => set(event.target.value)}
          className={cn(field.barcode && "font-mono", highlight(path))}
        />
        {listId && (
          <datalist id={listId}>
            {field.suggestions!.map((suggestion) => (
              <option key={suggestion} value={suggestion} />
            ))}
          </datalist>
        )}
        {changedHint(path, field.barcode && base ? PROPOSAL_POINTS["product.code"] : undefined)}
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      {barcode && (
        <div className="flex items-center gap-3 rounded-lg border bg-secondary/40 px-3 py-2.5">
          <span className="font-mono text-sm">{barcode.code}</span>
          <span className="text-xs text-muted-foreground">{barcode.attribute === "isbn" ? t("barcodeIsbn") : t("barcodeEan")}</span>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-[96px_1fr]">
        <div className="flex flex-col gap-2">
          {image ? (
            // eslint-disable-next-line @next/next/no-img-element -- image proposée, hors des hôtes de next/image
            <img src={image} alt="" className={cn("aspect-[2/3] w-24 rounded-md border object-cover", highlight("image"))} />
          ) : (
            <div className="grid aspect-[2/3] w-24 place-items-center rounded-md border border-dashed text-muted-foreground">
              <ImagePlus className="size-5" aria-hidden />
            </div>
          )}
          <label className="cursor-pointer text-xs text-primary hover:underline">
            {uploading ? t("uploading") : image ? t("replaceImage") : t("addImage")}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              className="sr-only"
              disabled={uploading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleUpload(file);
                event.target.value = "";
              }}
            />
          </label>
          {image && (
            <button type="button" className="text-left text-xs text-muted-foreground hover:underline" onClick={() => setImage("")}>
              {t("removeImage")}
            </button>
          )}
        </div>

        <div className="grid content-start gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="proposal-name">{label("name")}</Label>
            <Input id="proposal-name" value={name} onChange={(event) => setName(event.target.value)} className={cn(highlight("name"))} />
            {changedHint("name")}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="proposal-kind">{label("kind")}</Label>
            <select
              id="proposal-kind"
              value={kind}
              onChange={(event) => setKind(event.target.value)}
              className={cn(
                "h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none dark:bg-input/30",
                highlight("kind")
              )}
            >
              {PRODUCT_KIND_KEYS.map((key) => (
                <option key={key} value={key}>
                  {tKinds(key)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="proposal-set">{label("setCode")}</Label>
            <Input id="proposal-set" value={setCode} onChange={(event) => setSetCode(event.target.value)} className={cn(highlight("setCode"))} />
            {changedHint("setCode")}
          </div>
          {context.fields.map(renderField)}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="proposal-source">
          {t("source")} <span className="font-normal text-muted-foreground">· {t("required")}</span>
        </Label>
        <Input
          id="proposal-source"
          value={source}
          maxLength={SOURCE_MAX_LENGTH}
          placeholder={t("sourcePlaceholder")}
          onChange={(event) => setSource(event.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="proposal-message">
          {t("message")} <span className="font-normal text-muted-foreground">· {t("optional")}</span>
        </Label>
        <Textarea
          id="proposal-message"
          value={message}
          rows={2}
          maxLength={MESSAGE_MAX_LENGTH}
          placeholder={t("messagePlaceholder")}
          onChange={(event) => setMessage(event.target.value)}
        />
      </div>

      {locked.length > 0 && (
        <div className="flex gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-[13px]">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          <p>{t("lockedFields", { fields: locked.map(label).join(", ") })}</p>
        </div>
      )}

      <div className="flex gap-2.5 rounded-lg border bg-secondary/40 px-3 py-2.5 text-[13px]">
        <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <p className="text-muted-foreground">
          {context.direct ? (
            <>
              <b className="font-medium text-foreground">{t("directTitle")}</b> {t("directText")}
            </>
          ) : (
            <>
              <b className="font-medium text-foreground">{t("reviewedTitle")}</b> {t("reviewedText")}
            </>
          )}{" "}
          {points > 0 && (
            <span className="font-mono text-amber-600 dark:text-amber-400">{t("pointsIfPublished", { points })}</span>
          )}
        </p>
      </div>

      {isCreate && mode === "create" && (
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={addToCollection} onCheckedChange={setAddToCollection} />
          {t("addToCollection")}
        </label>
      )}

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" onClick={onCancel} disabled={pending}>
          {t("cancel")}
        </Button>
        <Button onClick={submit} disabled={pending || uploading || context.suspended}>
          {pending ? <Loader2 className="animate-spin" /> : isCreate ? <PackagePlus /> : <Send />}
          {mode === "resubmit"
            ? t("resubmit")
            : isCreate
              ? t("submitCreate")
              : t("submitEdit", { count: changedPaths.length })}
        </Button>
      </div>
    </div>
  );
}
