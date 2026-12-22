"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { DateTime } from "luxon";
import { useTranslations } from "next-intl";
import {
  BellRing,
  Boxes,
  HandHelping,
  Tag,
  ChevronDown,
  ChevronUp,
  Loader2,
  Package,
  PackageCheck,
  PackageOpen,
  Plus,
  Trash2,
  Unlink,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { PAINT_STATE_KEYS, type PaintStateKey } from "@/lib/constants/paint-states";
import { normalizeBarcode } from "@/lib/products/barcode";
import {
  BOOK_CONDITION_KEYS,
  BOOK_FORMAT_KEYS,
  DEFAULT_BOOK_FORMAT,
  hasPrint,
  type BookConditionKey,
  type BookFormatKey,
} from "@/lib/constants/book-copies";
import { RPG_ATTRIBUTES, RPG_STANDARD_VARIANT } from "@/lib/constants/rpg-products";
import { splitPrintings } from "@/lib/products/printings";
import type { ProductProfile } from "@/lib/products/profile";
import { readEditorInfo } from "@/lib/products/editor-info";
import type { CommunityStats, Tracking } from "@/lib/products/tracking";
import PaintStateBadge from "./PaintStateBadge";
import ProductAbout from "./ProductAbout";
import ProductTracking from "./ProductTracking";
import AddToWishlistButton from "@/components/AddToWishlistButton";
import LendDialog from "@/components/loans/LendDialog";
import SocialOwnershipPanel from "@/components/loans/SocialOwnershipPanel";
import SellCopyDialog, { type ForSale } from "@/components/sell/SellCopyDialog";
import { toast } from "sonner";

const CURRENCIES = ["EUR", "USD", "GBP", "JPY", "CNY"] as const;

type ResolvedContent = {
  productId: string;
  quantity: number;
  name: string;
  image?: string;
  kind: string;
  owned: number;
};

type Completion = { owned: number; total: number; complete: boolean };

type Entry = {
  id: string;
  paintState?: PaintStateKey;
  format?: BookFormatKey;
  condition?: BookConditionKey;
  borrowedBy?: string;
  sealed?: boolean;
  obtainedAt?: string;
  acquisitionPrice?: number;
  acquisitionCurrency?: string;
  fromProductEntryId?: string;
  box?: Completion;
  /** Ce que le retrait de cet exemplaire emporterait avec lui. */
  attachedCopies: number;
  /** Prêt en cours (dates, emprunteur Joutes) ; un ancien prêt n'a que `borrowedBy`. */
  loan?: { id: string; borrowerName: string; borrowerUserId?: string; lentAt: string; dueAt?: string; note?: string };
  forSale?: ForSale;
};

export type ProductDetail = {
  profile: ProductProfile;
  translations: { id: string; name: string; lang?: string; variant?: string; barcode?: string; owned: number }[];
  attributes: Record<string, unknown>;
  id: string;
  name: string;
  kind: string;
  setCode?: string;
  image?: string;
  contents: ResolvedContent[];
  content: Completion;
  quantity: number;
  entries: Entry[];
  containers: { id: string; name: string; image?: string; kind: string; owned: number }[];
  /** Le titre suivi : `work`, sinon l'identifiant du produit (issue #460). */
  trackingKey: string;
  /** Scénario ou recueil : il se joue ; sinon il se lit. */
  adventure: boolean;
  /** Absent hors profil « livres » ou sans session ; `null` = pas encore de suivi. */
  tracking?: Tracking | null;
  community: CommunityStats | null;
};

/**
 * Gestion des exemplaires d'un produit.
 *
 * Le choix « j'ai la boîte » / « j'ai juste cette figurine » ne se pose jamais
 * en question bloquante : il se joue à l'endroit du clic. Ajouter depuis
 * l'en-tête ajoute le produit (avec son contenu, case cochée d'avance et
 * chiffrée) ; ajouter depuis une ligne du contenu n'ajoute que cette figurine.
 */
export default function ProductManager({
  gameSlug,
  productId,
  apiBasePath = "/api/collection",
  onChanged,
  scannedCode,
  publicView = false,
  onTrackingChanged,
}: {
  gameSlug: string;
  productId: string;
  apiBasePath?: string;
  /**
   * Fiche consultée sans compte : seulement ce que dit le catalogue et
   * « Sur Joutes », lus par la route publique `/api/games/…`.
   */
  publicView?: boolean;
  /** Le suivi a changé : la grille relira statuts, filtre et carnet de jeu. */
  onTrackingChanged?: () => void;
  onChanged?: (quantity: number) => void;
  /** Code-barres qui a ouvert la fiche : il est mis en évidence. */
  scannedCode?: string;
}) {
  const t = useTranslations("Collection.products");
  const tLoans = useTranslations("Loans");

  const [detail, setDetail] = useState<ProductDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showEntries, setShowEntries] = useState(false);

  // Formulaire d'ajout
  const [paintState, setPaintState] = useState<PaintStateKey | "">("");
  const [format, setFormat] = useState<BookFormatKey>(DEFAULT_BOOK_FORMAT);
  const [condition, setCondition] = useState<BookConditionKey | "">("");
  const [lendTarget, setLendTarget] = useState<Entry | null>(null);
  const [sellTarget, setSellTarget] = useState<Entry | null>(null);
  const [sealed, setSealed] = useState(false);
  const [addContents, setAddContents] = useState(true);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [obtainedAt, setObtainedAt] = useState(() => DateTime.now().toISODate() ?? "");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState<string>("EUR");

  const load = useCallback(async () => {
    setLoading(true);
    setError(false);
    try {
      const response = await fetch(
        `${publicView ? "/api" : apiBasePath}/games/${encodeURIComponent(gameSlug)}/products/${encodeURIComponent(productId)}`
      );
      if (!response.ok) throw new Error("failed");
      const data: ProductDetail = await response.json();
      setDetail(data);
      if (!publicView) onChanged?.(data.quantity);
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
  }, [apiBasePath, gameSlug, productId, onChanged, publicView]);

  useEffect(() => {
    void load();
  }, [load]);

  const isContainer = (detail?.contents.length ?? 0) > 0;
  const books = detail?.profile === "books";
  const info = useMemo(() => readEditorInfo(detail?.attributes), [detail?.attributes]);
  // Le suivi est personnel : il ne s'ouvre que depuis sa propre collection
  // (la route rend `tracking` à `undefined` ailleurs).
  const tracked = books && !publicView && detail?.tracking !== undefined;

  const addOne = async (targetProductId: string, options?: { withContents?: boolean }) => {
    setBusy(true);
    try {
      const kept = detail?.contents
        .map((line) => line.productId)
        .filter((id) => !excluded.has(id));

      const response = await fetch(`${apiBasePath}/products?gameSlug=${encodeURIComponent(gameSlug)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: targetProductId,
          ...(options?.withContents === false ? { addContents: false } : {}),
          ...(options?.withContents && kept && excluded.size > 0 ? { contents: kept } : {}),
          ...(books
            ? { format, ...(condition && hasPrint(format) ? { condition } : {}) }
            : paintState
              ? { paintState }
              : {}),
          ...(sealed ? { sealed: true } : {}),
          ...(obtainedAt ? { obtainedAt } : {}),
          ...(price ? { acquisitionPrice: Number(price), acquisitionCurrency: currency } : {}),
        }),
      });
      if (!response.ok) throw new Error("failed");
      await load();
      setShowAdd(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const removeEntry = async (entryId: string, broughtCount: number) => {
    if (broughtCount > 0 && !confirm(t("copies.removeBoxWarning", { count: broughtCount }))) {
      return;
    }
    setBusy(true);
    try {
      const response = await fetch(`${apiBasePath}/products/${encodeURIComponent(entryId)}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("failed");
      await load();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  // Collection d'un groupe : `apiBasePath` vaut `/api/play-groups/<id>/collection`.
  const playGroupId = /^\/api\/play-groups\/([^/]+)\//.exec(apiBasePath)?.[1];

  const postAction = async (url: string, body?: Record<string, unknown>) => {
    setBusy(true);
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        toast.error(data.error ?? tLoans("errors.generic"));
        return false;
      }
      return true;
    } finally {
      setBusy(false);
    }
  };

  const returnEntry = async (entry: Entry) => {
    const ok = await postAction("/api/loans/return", {
      itemType: "product",
      entryId: entry.id,
      ...(playGroupId ? { playGroupId } : {}),
    });
    if (ok) await load();
  };

  const remindBorrower = async (entry: Entry) => {
    if (!entry.loan) return;
    if (await postAction(`/api/loans/${entry.loan.id}/remind`)) toast.success(tLoans("reminded"));
  };

  const unlist = async (entry: Entry) => {
    if (!entry.forSale) return;
    setBusy(true);
    try {
      const response = await fetch(`/api/sell-lists/${entry.forSale.sellListId}/items/${entry.forSale.itemId}`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("failed");
      await load();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const patchEntry = async (entryId: string, body: Record<string, unknown>) => {
    setBusy(true);
    try {
      const response = await fetch(`${apiBasePath}/products/${encodeURIComponent(entryId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error("failed");
      await load();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  if (loading && !detail) {
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        {t("copies.loading")}
      </p>
    );
  }

  if (!detail) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed py-8 text-center">
        <p className="text-sm text-muted-foreground">{t("empty.loadError")}</p>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          {t("filters.retry")}
        </Button>
      </div>
    );
  }

  const keptCount = detail.contents
    .filter((line) => !excluded.has(line.productId))
    .reduce((sum, line) => sum + line.quantity, 0);

  const about = books ? (
    <ProductAbout
      info={info}
      community={detail.community}
      adventure={detail.adventure}
      showScenarios={!tracked}
    />
  ) : null;

  if (publicView) {
    return (
      <div className="space-y-4">
        {books && <BookFacts detail={detail} authors={info.authors} scannedCode={scannedCode} />}
        {about}
        <p className="rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
          {t(books ? "tracking.signInHint" : "tracking.signInHintCollection")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {books && <BookFacts detail={detail} authors={info.authors} scannedCode={scannedCode} />}
      {about}
      {tracked ? (
        <ProductTracking
          baseUrl={`${apiBasePath}/games/${encodeURIComponent(gameSlug)}/products/${encodeURIComponent(detail.id)}/tracking`}
          productName={detail.name}
          adventure={detail.adventure}
          scenarios={info.scenarios}
          tracking={detail.tracking ?? null}
          onCommunity={(community) => {
            setDetail((current) => (current ? { ...current, community } : current));
            onTrackingChanged?.();
          }}
        />
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm">
          <span className="font-semibold tabular-nums">{detail.quantity}</span>{" "}
          <span className="text-muted-foreground">{t("copies.owned", { count: detail.quantity })}</span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <AddToWishlistButton
            cardId={detail.id}
            productId={detail.id}
            anyLanguageOption={books && typeof detail.attributes[RPG_ATTRIBUTES.work] === "string"}
            gameSlug={gameSlug}
            cardName={detail.name}
            setCode=""
            collectorNumber=""
            image={detail.image ?? ""}
          />
          <Button variant="outline" size="sm" onClick={() => setShowAdd((open) => !open)}>
            <Plus className="size-4" />
            {t("add.trigger")}
            {showAdd ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </Button>
        </div>
      </div>

      {showAdd && (
        <div className="space-y-3 rounded-lg border p-3">
          {books ? (
            <>
              <ChipChoice
                label={t("add.format")}
                values={BOOK_FORMAT_KEYS}
                active={format}
                onChange={(value) => setFormat(value)}
                labelOf={(value) => t(`formats.${value}`)}
              />
              {hasPrint(format) && (
                <ChipChoice
                  label={t("add.condition")}
                  values={BOOK_CONDITION_KEYS}
                  active={condition}
                  onChange={(value) => setCondition((current) => (current === value ? "" : value))}
                  labelOf={(value) => t(`conditions.${value}`)}
                />
              )}
            </>
          ) : (
          <div>
            <Label className="mb-1.5 block text-xs">{t("add.paintState")}</Label>
            <div className="flex flex-wrap gap-1">
              {PAINT_STATE_KEYS.map((state) => (
                <button
                  key={state}
                  type="button"
                  onClick={() => setPaintState((current) => (current === state ? "" : state))}
                  aria-pressed={paintState === state}
                  className={`rounded-full border px-2 py-0.5 text-xs transition-colors ${
                    paintState === state ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"
                  }`}
                >
                  {t(`paintStates.${state}`)}
                </button>
              ))}
            </div>
          </div>
          )}

          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={sealed}
              onCheckedChange={(checked) => {
                const next = checked === true;
                setSealed(next);
                // Une boîte encore scellée n'a rien livré : proposer d'en verser
                // le contenu serait se contredire. L'utilisateur peut recocher.
                if (next) setAddContents(false);
              }}
            />
            {t(books ? "add.sealedBook" : "add.sealed")}
          </label>

          {isContainer && (
            <div className="space-y-2 rounded-lg border border-dashed p-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={addContents}
                  onCheckedChange={(checked) => setAddContents(checked === true)}
                />
                {t(books ? "add.withContentsItems" : "add.withContents", { count: keptCount })}
              </label>
              {addContents && (
                <>
                  <p className="text-xs text-muted-foreground">{t("add.withContentsHint")}</p>
                  <ul className="space-y-1">
                    {detail.contents.map((line) => (
                      <li key={line.productId} className="flex items-center gap-2 text-sm">
                        <Checkbox aria-label={line.name}
                          checked={!excluded.has(line.productId)}
                          onCheckedChange={(checked) =>
                            setExcluded((prev) => {
                              const next = new Set(prev);
                              if (checked === true) next.delete(line.productId);
                              else next.add(line.productId);
                              return next;
                            })
                          }
                        />
                        <span className="min-w-0 flex-1 truncate">{line.name}</span>
                        <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                          ×{line.quantity}
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label className="mb-1.5 block text-xs">{t("add.obtainedAt")}</Label>
              <Input aria-label={t("add.obtainedAt")} type="date" value={obtainedAt} onChange={(e) => setObtainedAt(e.target.value)} />
            </div>
            <div>
              <Label className="mb-1.5 block text-xs">{t("add.price")}</Label>
              <div className="flex gap-1">
                <Input aria-label={t("add.price")}
                  type="number"
                  min={0}
                  step="0.01"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="min-w-0"
                />
                <select aria-label={tLoans("sell.currency")}
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="rounded-md border border-input bg-transparent px-2 text-sm"
                >
                  {CURRENCIES.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <Button
            size="sm"
            disabled={busy}
            onClick={() => void addOne(detail.id, { withContents: isContainer && addContents })}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
            {isContainer && addContents
              ? t(books ? "add.submitWithContentsItems" : "add.submitWithContents", { count: keptCount })
              : t("add.submit")}
          </Button>
        </div>
      )}

      {detail.entries.length > 0 && (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => setShowEntries((open) => !open)}
            className="flex items-center gap-1 text-sm font-medium"
          >
            {t("copies.title")}
            {showEntries ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
          </button>

          {showEntries && (
            <ul className="space-y-2">
              {detail.entries.map((entry) => (
                <li key={entry.id} className="space-y-1.5 rounded-lg border p-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {books ? (
                      <>
                        <Badge variant="outline">{t(`formats.${entry.format ?? DEFAULT_BOOK_FORMAT}`)}</Badge>
                        {entry.condition && hasPrint(entry.format) && (
                          <Badge variant="secondary">{t(`conditions.${entry.condition}`)}</Badge>
                        )}
                      </>
                    ) : (
                      <PaintStateBadge state={entry.paintState} sealed={entry.sealed} />
                    )}
                    {entry.borrowedBy && (
                      <Badge variant="outline" className="border-amber-500/50 text-amber-700 dark:text-amber-300">
                        {entry.loan?.lentAt
                          ? tLoans("lentSince", {
                              name: entry.borrowedBy,
                              date: DateTime.fromISO(entry.loan.lentAt).toLocaleString(DateTime.DATE_MED),
                            })
                          : t("copies.lentTo", { name: entry.borrowedBy })}
                      </Badge>
                    )}
                    {entry.loan?.dueAt && (
                      <span className="text-xs text-muted-foreground">
                        {tLoans("dueOn", { date: DateTime.fromISO(entry.loan.dueAt).toLocaleString(DateTime.DATE_MED) })}
                      </span>
                    )}
                    {entry.forSale && (
                      <Badge variant="outline" className="border-green-500/50 text-green-700 dark:text-green-300">
                        {entry.forSale.price !== undefined
                          ? tLoans("forSalePrice", {
                              price: new Intl.NumberFormat(undefined, {
                                style: "currency",
                                currency: entry.forSale.currency ?? "EUR",
                              }).format(entry.forSale.price),
                            })
                          : tLoans("forSale")}
                      </Badge>
                    )}
                    {entry.sealed && <Badge variant="outline">{t(books ? "copies.sealedBook" : "copies.sealed")}</Badge>}
                    {entry.obtainedAt && (
                      <span className="text-xs text-muted-foreground">
                        {DateTime.fromISO(entry.obtainedAt).toLocaleString(DateTime.DATE_MED)}
                      </span>
                    )}
                    {entry.acquisitionPrice !== undefined && (
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {entry.acquisitionPrice} {entry.acquisitionCurrency ?? ""}
                      </span>
                    )}
                    {entry.box && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                          entry.box.complete ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-muted"
                        }`}
                        title={t("copies.boxHint")}
                      >
                        {entry.box.complete ? (
                          <PackageCheck className="size-3" />
                        ) : (
                          <PackageOpen className="size-3" />
                        )}
                        {entry.box.owned}/{entry.box.total}
                      </span>
                    )}
                  </div>

                  {books ? (
                    <div className="flex flex-wrap items-center gap-1">
                      {BOOK_FORMAT_KEYS.map((value) => (
                        <ChipButton
                          key={value}
                          active={(entry.format ?? DEFAULT_BOOK_FORMAT) === value}
                          disabled={busy}
                          onClick={() => void patchEntry(entry.id, { format: value })}
                        >
                          {t(`formats.${value}`)}
                        </ChipButton>
                      ))}
                      {hasPrint(entry.format) && (
                        <>
                          <span className="mx-1 h-3 w-px bg-border" aria-hidden />
                          {BOOK_CONDITION_KEYS.map((value) => (
                            <ChipButton
                              key={value}
                              active={entry.condition === value}
                              disabled={busy}
                              onClick={() =>
                                void patchEntry(entry.id, { condition: entry.condition === value ? null : value })
                              }
                            >
                              {t(`conditions.${value}`)}
                            </ChipButton>
                          ))}
                        </>
                      )}
                    </div>
                  ) : (
                  <div className="flex flex-wrap items-center gap-1">
                    {PAINT_STATE_KEYS.map((state) => (
                      <button
                        key={state}
                        type="button"
                        disabled={busy || entry.sealed}
                        onClick={() => void patchEntry(entry.id, { paintState: state })}
                        aria-pressed={entry.paintState === state}
                        title={entry.sealed ? t("copies.sealedLocked") : undefined}
                        className={`rounded-full border px-1.5 py-0.5 text-[10px] transition-colors disabled:opacity-40 ${
                          entry.paintState === state
                            ? "border-primary bg-primary/10 text-primary"
                            : "text-muted-foreground"
                        }`}
                      >
                        {t(`paintStates.${state}`)}
                      </button>
                    ))}
                  </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    {entry.borrowedBy ? (
                      <>
                        <Button variant="outline" size="sm" disabled={busy} onClick={() => void returnEntry(entry)}>
                          {t("copies.returned")}
                        </Button>
                        {entry.loan?.borrowerUserId && (
                          <Button variant="outline" size="sm" disabled={busy} onClick={() => void remindBorrower(entry)}>
                            <BellRing className="size-3.5" />
                            {tLoans("remind")}
                          </Button>
                        )}
                      </>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy || entry.format === "pdf" || Boolean(entry.forSale)}
                        title={
                          entry.format === "pdf"
                            ? tLoans("pdfNoLend")
                            : entry.forSale
                              ? tLoans("forSaleNoLend")
                              : undefined
                        }
                        onClick={() => setLendTarget(entry)}
                      >
                        <HandHelping className="size-3.5" />
                        {t("copies.lend")}
                      </Button>
                    )}
                    {entry.forSale ? (
                      <>
                        <Button variant="outline" size="sm" disabled={busy} onClick={() => setSellTarget(entry)}>
                          <Tag className="size-3.5" />
                          {tLoans("sell.editListing")}
                        </Button>
                        <Button variant="ghost" size="sm" disabled={busy} onClick={() => void unlist(entry)}>
                          {tLoans("sell.unlist")}
                        </Button>
                      </>
                    ) : (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy || Boolean(entry.borrowedBy) || entry.format === "pdf"}
                        title={entry.borrowedBy ? tLoans("lentNoSale") : entry.format === "pdf" ? tLoans("pdfNoSale") : undefined}
                        onClick={() => setSellTarget(entry)}
                      >
                        <Tag className="size-3.5" />
                        {tLoans("sell.trigger")}
                      </Button>
                    )}
                    {entry.sealed && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => void patchEntry(entry.id, { sealed: false })}
                      >
                        {t("copies.unseal")}
                      </Button>
                    )}
                    {entry.fromProductEntryId && (
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={busy}
                        onClick={() => void patchEntry(entry.id, { detach: true })}
                        title={t("copies.detachHint")}
                      >
                        <Unlink className="size-3.5" />
                        {t("copies.detach")}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      onClick={() => void removeEntry(entry.id, entry.attachedCopies)}
                      className="text-destructive"
                    >
                      <Trash2 className="size-3.5" />
                      {t("copies.remove")}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {isContainer && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-sm font-medium">
            <Boxes className="size-4 text-muted-foreground" />
            {t("contents.title")}
            <span className="text-xs font-normal text-muted-foreground tabular-nums">
              {detail.content.owned}/{detail.content.total}
            </span>
          </p>
          <ul className="space-y-1">
            {detail.contents.map((line) => (
              <li key={line.productId} className="flex items-center gap-2 rounded-lg border p-1.5">
                {line.image ? (
                  <Image
                    src={line.image}
                    alt=""
                    width={40}
                    height={40}
                    unoptimized
                    className="size-10 shrink-0 rounded object-cover"
                  />
                ) : (
                  <span className="flex size-10 shrink-0 items-center justify-center rounded bg-muted">
                    <Package className="size-4 text-muted-foreground" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{line.name}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums">
                    {t("contents.required", { count: line.quantity })}
                  </span>
                </span>
                <span
                  className={`shrink-0 text-sm font-semibold tabular-nums ${
                    line.owned >= line.quantity ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                  }`}
                >
                  ×{line.owned}
                </span>
                <Button
                  variant="outline"
                  size="icon-sm"
                  className="size-7 shrink-0"
                  disabled={busy}
                  onClick={() => void addOne(line.productId, { withContents: false })}
                  aria-label={t("contents.addOne", { name: line.name })}
                >
                  <Plus className="size-3.5" />
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!isContainer && detail.containers.length > 0 && (
        <div className="space-y-2">
          <p className="text-sm font-medium">{t("contents.presentIn")}</p>
          <ul className="space-y-1">
            {detail.containers.map((container) => (
              <li key={container.id} className="flex items-center gap-2 rounded-lg border p-1.5 text-sm">
                {container.image ? (
                  <Image
                    src={container.image}
                    alt=""
                    width={32}
                    height={32}
                    unoptimized
                    className="size-8 shrink-0 rounded object-cover"
                  />
                ) : (
                  <span className="flex size-8 shrink-0 items-center justify-center rounded bg-muted">
                    <Boxes className="size-4 text-muted-foreground" />
                  </span>
                )}
                <span className="min-w-0 flex-1 truncate">{container.name}</span>
                {container.owned > 0 && (
                  <span className="shrink-0 text-xs font-semibold text-emerald-600 dark:text-emerald-400 tabular-nums">
                    ×{container.owned}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!playGroupId && (
        <SocialOwnershipPanel
          target={{ itemType: "product", productId: detail.id, gameSlug, anyLanguage: books }}
          name={detail.name}
        />
      )}

      {lendTarget && (
        <LendDialog
          open
          onOpenChange={(open) => !open && setLendTarget(null)}
          itemType="product"
          entryId={lendTarget.id}
          name={detail.name}
          image={detail.image}
          detail={copyDetail(lendTarget)}
          gameSlug={gameSlug}
          playGroupId={playGroupId}
          onLent={() => void load()}
        />
      )}
      {sellTarget && (
        <SellCopyDialog
          open
          onOpenChange={(open) => !open && setSellTarget(null)}
          entryId={sellTarget.id}
          gameSlug={gameSlug}
          name={detail.name}
          detail={copyDetail(sellTarget)}
          acquisitionPrice={
            sellTarget.acquisitionPrice !== undefined
              ? { amount: sellTarget.acquisitionPrice, currency: sellTarget.acquisitionCurrency }
              : undefined
          }
          playGroupId={playGroupId}
          forSale={sellTarget.forSale}
          onSaved={() => void load()}
        />
      )}

      {error && <p className="text-sm text-destructive">{t("empty.loadError")}</p>}
    </div>
  );

  function copyDetail(entry: Entry): string | undefined {
    if (!books) return undefined;
    return [
      t(`formats.${entry.format ?? DEFAULT_BOOK_FORMAT}`),
      entry.condition && hasPrint(entry.format) ? t(`conditions.${entry.condition}`) : null,
    ]
      .filter(Boolean)
      .join(" · ");
  }
}

function ChipButton({
  active,
  disabled,
  onClick,
  children,
}: {
  active: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full border px-1.5 py-0.5 text-[10px] transition-colors disabled:opacity-40 ${
        active ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function ChipChoice<T extends string>({
  label,
  values,
  active,
  onChange,
  labelOf,
}: {
  label: string;
  values: readonly T[];
  active: T | "";
  onChange: (value: T) => void;
  labelOf: (value: T) => string;
}) {
  return (
    <div>
      <Label className="mb-1.5 block text-xs">{label}</Label>
      <div className="flex flex-wrap gap-1">
        {values.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => onChange(value)}
            aria-pressed={active === value}
            className={`rounded-full border px-2 py-0.5 text-xs transition-colors ${
              active === value ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"
            }`}
          >
            {labelOf(value)}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Ce que la source dit d'un livre : catégorie, langue, ISBN, sortie, pages, et
 * les autres impressions du même titre. Une ligne n'apparaît que si l'import
 * l'a renseignée — rien n'est deviné.
 *
 * Les autres impressions se rangent en deux lignes : les **autres versions**
 * (même langue, une autre variante : le collector du livre standard, et
 * inversement) et les **traductions**.
 */
function BookFacts({
  detail,
  authors,
  scannedCode,
}: {
  detail: ProductDetail;
  authors: string[];
  scannedCode?: string;
}) {
  const t = useTranslations("Collection.products");
  const read = (key: string) => {
    const value = detail.attributes[key];
    return typeof value === "string" || typeof value === "number" ? String(value) : undefined;
  };

  const rows = [
    ["category", read(RPG_ATTRIBUTES.category)],
    ["variant", read(RPG_ATTRIBUTES.variant)],
    ["lang", read(RPG_ATTRIBUTES.lang)],
    ["publisher", read(RPG_ATTRIBUTES.publisher)],
    ["authors", authors.length > 0 ? authors.join(", ") : undefined],
    ["releaseDate", read(RPG_ATTRIBUTES.releaseDate)],
    ["pages", read(RPG_ATTRIBUTES.pages)],
    ["isbn", read(RPG_ATTRIBUTES.isbn)],
    ["ean", read(RPG_ATTRIBUTES.ean)],
    ["sku", read(RPG_ATTRIBUTES.sku)],
  ].filter((row): row is [string, string] => row[1] !== undefined);

  const lang = read(RPG_ATTRIBUTES.lang);
  const { versions, translations } = splitPrintings(detail.translations, lang);

  if (rows.length === 0 && detail.translations.length === 0) {
    return null;
  }

  return (
    <div className="flex gap-4">
      {detail.image ? (
        <Image
          src={detail.image}
          alt=""
          width={96}
          height={144}
          unoptimized
          className="hidden aspect-[2/3] w-24 shrink-0 rounded-md object-cover sm:block"
        />
      ) : null}
      <dl className="grid min-w-0 flex-1 grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {rows.map(([key, value]) => (
          <div key={key} className="contents">
            <dt className="text-muted-foreground">{t(`facts.${key}`)}</dt>
            <dd className={`min-w-0 break-words ${key === "isbn" || key === "ean" || key === "sku" ? "font-mono text-xs leading-5" : ""}`}>
              {scannedCode && (key === "isbn" || key === "ean") && normalizeBarcode(value)?.code === scannedCode ? (
                <>
                  <mark className="rounded bg-primary/15 px-1 text-foreground">{value}</mark>{" "}
                  <span className="font-sans text-xs text-muted-foreground">{t("scan.scannedMark")}</span>
                </>
              ) : (
                value
              )}
            </dd>
          </div>
        ))}
        {versions.length > 0 && (
          <div className="contents">
            <dt className="text-muted-foreground">{t("facts.otherVersions")}</dt>
            <dd className="flex min-w-0 flex-col gap-0.5">
              {versions.map((other) => (
                <span key={other.id} className="inline-flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded-full border px-1.5 text-[10px] font-semibold leading-4 ${
                      other.variant
                        ? "border-violet-500/40 bg-violet-500/15 text-violet-800 dark:text-violet-200"
                        : "text-muted-foreground"
                    }`}
                  >
                    {other.variant ?? RPG_STANDARD_VARIANT}
                  </span>
                  <span>{other.name}</span>
                  {other.barcode ? (
                    <span className="font-mono text-xs text-muted-foreground">{other.barcode}</span>
                  ) : null}
                  <OwnedCount owned={other.owned} />
                </span>
              ))}
            </dd>
          </div>
        )}
        {translations.length > 0 && (
          <div className="contents">
            <dt className="text-muted-foreground">{t("facts.translations")}</dt>
            <dd className="min-w-0">
              {translations.map((other) => (
                <span key={other.id} className="mr-2 inline-flex items-center gap-1">
                  {other.lang ? (
                    <span className="rounded border px-1 font-mono text-[10px] leading-4">{other.lang}</span>
                  ) : null}
                  <span>{other.name}</span>
                  {other.variant ? (
                    <span className="rounded-full border border-violet-500/40 bg-violet-500/15 px-1.5 text-[10px] font-semibold leading-4 text-violet-800 dark:text-violet-200">
                      {other.variant}
                    </span>
                  ) : null}
                  <OwnedCount owned={other.owned} />
                </span>
              ))}
            </dd>
          </div>
        )}
      </dl>
    </div>
  );
}

function OwnedCount({ owned }: { owned: number }) {
  return owned > 0 ? (
    <span className="text-xs font-semibold text-emerald-600 tabular-nums dark:text-emerald-400">×{owned}</span>
  ) : null;
}
