"use client";

import { useEffect, useState } from "react";
import { DateTime } from "luxon";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Checkbox } from "@/components/ui/checkbox.tsx";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.tsx";
import { BellRing, ChevronDown, ChevronUp, HandHelping, Loader2, Plus, Tag, Trash2, Undo2, X } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import LendDialog from "@/components/loans/LendDialog.tsx";
import type { Loan } from "@/lib/types/Loan.ts";
import PrintingPicker from "@/components/PrintingPicker.tsx";
import { resolvePrinting } from "@/lib/cards/printings.ts";
import type { CardPrinting } from "@/lib/types/card.ts";

const CONDITIONS = ["Damaged", "Played", "Good", "Near Mint", "Mint"] as const;
const PRIMARY_LANGUAGES = [
  { code: "FR", label: "🇫🇷 Français" },
  { code: "EN", label: "🇬🇧 Anglais" },
  { code: "ZH", label: "🇨🇳 Chinois" },
] as const;
const SECONDARY_LANGUAGES = [
  { code: "IT", label: "🇮🇹 Italien" },
  { code: "JA", label: "🇯🇵 Japonais" },
  { code: "KO", label: "🇰🇷 Coréen" },
] as const;
const CURRENCIES = ["EUR", "USD", "GBP", "JPY", "CNY"] as const;

type Condition = (typeof CONDITIONS)[number];
type LanguageCode =
  | (typeof PRIMARY_LANGUAGES)[number]["code"]
  | (typeof SECONDARY_LANGUAGES)[number]["code"];
type CurrencyCode = (typeof CURRENCIES)[number];

type ForSaleInfo = {
  itemId: string;
  sellListId: string;
  price?: number;
  currency?: CurrencyCode;
  note?: string;
};

type CollectionEntry = {
  id: string;
  foil?: boolean;
  printingId?: string;
  printingName?: string;
  language?: LanguageCode;
  condition?: Condition;
  grade?: number;
  obtainedAt?: string;
  acquisitionPrice?: number;
  acquisitionCurrency?: CurrencyCode;
  borrowedBy?: string;
  forSale?: ForSaleInfo;
  /** Prêt suivi en cours (absent pour un ancien « prêté à » en texte libre). */
  loan?: Loan;
};

type CollectionManagerProps = {
  cardId: string;
  gameSlug: string;
  cardName: string;
  setCode: string;
  collectorNumber: string;
  image: string;
  /** Carte qui n'existe qu'en foil : les exemplaires ajoutés le sont toujours. */
  alwaysFoil?: boolean;
  /** Variantes d'impression de la carte, proposées au moment de l'ajout. */
  printings?: CardPrinting[];
  onChange?: (quantity: number) => void;
  /** API prefix to use for reads/writes — override to manage a play-group's shared collection instead of the current user's. */
  apiBasePath?: string;
  /** Set when managing a play-group's shared collection — the copies are lent to the group's members. */
  playGroupId?: string;
  /**
   * Langues du jeu (`getLanguagesForGame`), en minuscules et dans l'ordre
   * d'affichage : seules celles-là sont proposées à l'ajout. Absent = toutes
   * les langues, les trois plus courantes en boutons et les autres en liste.
   */
  languages?: string[];
};

export default function CollectionManager({
  cardId,
  gameSlug,
  cardName,
  setCode,
  collectorNumber,
  image,
  alwaysFoil = false,
  printings,
  onChange,
  apiBasePath = "/api/collection",
  playGroupId,
  languages,
}: CollectionManagerProps) {
  const sellListApiBasePath = playGroupId ? `/api/play-groups/${playGroupId}/sell-list` : "/api/sell-lists/mine";

  const [entries, setEntries] = useState<CollectionEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [lendTarget, setLendTarget] = useState<CollectionEntry | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Add form state
  const [printingId, setPrintingId] = useState("");
  // La variante décide du foil : une variante imprimée en foil le verrouille,
  // comme une carte qui n'existe qu'en foil.
  const printingChoice = resolvePrinting({ foil: alwaysFoil, image, printings }, printingId || undefined);
  const foilLocked = printingChoice.foil;
  const [foil, setFoil] = useState(alwaysFoil);
  const effectiveFoil = foilLocked || foil;
  const [language, setLanguage] = useState<LanguageCode | "">("");
  const [condition, setCondition] = useState<Condition | "">("");
  const [grade, setGrade] = useState("");
  const [obtainedAt, setObtainedAt] = useState(DateTime.now().toISODate());
  const [acquisitionPrice, setAcquisitionPrice] = useState("");
  const [acquisitionCurrency, setAcquisitionCurrency] = useState<CurrencyCode>("EUR");
  const [adding, setAdding] = useState(false);
  const locale = useLocale();
  const t = useTranslations("Games");
  const tLoans = useTranslations("Loans");
  const primaryLanguages = [
    { code: "FR" as const, label: t("cards.collection.languages.fr") },
    { code: "EN" as const, label: t("cards.collection.languages.en") },
    { code: "ZH" as const, label: t("cards.collection.languages.zh") },
  ];
  const secondaryLanguages = [
    { code: "IT" as const, label: t("cards.collection.languages.it") },
    { code: "JA" as const, label: t("cards.collection.languages.ja") },
    { code: "KO" as const, label: t("cards.collection.languages.ko") },
  ];
  const languageOptions = [...primaryLanguages, ...secondaryLanguages];
  // Un jeu qui déclare ses langues les propose toutes en boutons, dans son
  // ordre : la liste est courte, et la langue la plus probable vient en tête.
  const shownPrimaryLanguages = languages
    ? languages.flatMap((code) => languageOptions.filter((option) => option.code.toLowerCase() === code))
    : primaryLanguages;
  const shownSecondaryLanguages = languages ? [] : secondaryLanguages;
  const conditionOptions = [
    { value: "Damaged" as const, label: t("cards.collection.conditions.damaged") },
    { value: "Played" as const, label: t("cards.collection.conditions.played") },
    { value: "Good" as const, label: t("cards.collection.conditions.good") },
    { value: "Near Mint" as const, label: t("cards.collection.conditions.nearMint") },
    { value: "Mint" as const, label: t("cards.collection.conditions.mint") },
  ];

  useEffect(() => {
    let active = true;

    async function fetchEntries() {
      setLoading(true);
      try {
        const res = await fetch(
          `${apiBasePath}/cards/${encodeURIComponent(cardId)}?gameSlug=${encodeURIComponent(gameSlug)}`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (!active) return;
        setEntries(Array.isArray(data.cards) ? data.cards : []);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    fetchEntries();

    return () => {
      active = false;
    };
  }, [cardId, gameSlug, apiBasePath, reloadKey]);

  async function addCard() {
    setAdding(true);
    try {
      const body: Record<string, unknown> = {
        cardId,
        name: cardName,
        setCode,
        collectorNumber,
        image: printingChoice.image ?? image,
      };
      if (effectiveFoil) body.foil = true;
      if (printingChoice.printingId) {
        body.printingId = printingChoice.printingId;
        if (printingChoice.printingName) body.printingName = printingChoice.printingName;
      }
      if (language.trim()) body.language = language.trim();
      if (condition) body.condition = condition;
      if (grade !== "") body.grade = parseFloat(grade);
      if (obtainedAt) body.obtainedAt = obtainedAt;
      if (acquisitionPrice !== "") {
        body.acquisitionPrice = parseFloat(acquisitionPrice);
        body.acquisitionCurrency = acquisitionCurrency;
      }

      const res = await fetch(`${apiBasePath}/cards`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        const data = await res.json();
        setEntries((prev) => {
          const next = [
            ...prev,
            {
              id: data.id,
              foil: effectiveFoil || undefined,
              printingId: printingChoice.printingId,
              printingName: printingChoice.printingName,
              language: language || undefined,
              condition: condition || undefined,
              grade: grade !== "" ? parseFloat(grade) : undefined,
              obtainedAt: obtainedAt || undefined,
              acquisitionPrice:
                acquisitionPrice !== "" ? parseFloat(acquisitionPrice) : undefined,
              acquisitionCurrency:
                acquisitionPrice !== "" ? acquisitionCurrency : undefined,
            },
          ];
          onChange?.(next.length);
          return next;
        });
        setFoil(alwaysFoil);
        setPrintingId("");
        setLanguage("");
        setCondition("");
        setGrade("");
        setObtainedAt(DateTime.now().toISODate());
        setAcquisitionPrice("");
        setAcquisitionCurrency("EUR");
        setDialogOpen(false);
      }
    } finally {
      setAdding(false);
    }
  }

  async function removeEntry(entryId: string) {
    const res = await fetch(
      `${apiBasePath}/cards/${encodeURIComponent(cardId)}?entryId=${encodeURIComponent(entryId)}`,
      { method: "DELETE" }
    );
    if (res.ok) {
      setEntries((prev) => {
        const next = prev.filter((e) => e.id !== entryId);
        onChange?.(next.length);
        return next;
      });
    }
  }

  async function postLoanAction(url: string, body?: Record<string, unknown>) {
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? tLoans("errors.generic"));
        return false;
      }
      return true;
    } finally {
      setBusy(false);
    }
  }

  async function returnEntry(entry: CollectionEntry) {
    const ok = await postLoanAction("/api/loans/return", {
      itemType: "card",
      entryId: entry.id,
      ...(playGroupId ? { playGroupId } : {}),
    });
    if (ok) setReloadKey((key) => key + 1);
  }

  async function remindBorrower(entry: CollectionEntry) {
    if (!entry.loan) return;
    if (await postLoanAction(`/api/loans/${entry.loan.id}/remind`)) toast.success(tLoans("reminded"));
  }

  function entryDetail(entry: CollectionEntry): string {
    return [
      `${setCode}-${collectorNumber}`,
      entry.foil ? t("cards.collection.badges.foil") : null,
      entry.printingName,
      entry.language,
      entry.condition,
    ]
      .filter(Boolean)
      .join(" · ");
  }

  async function listForSale(entryId: string, price: number | undefined, currency: CurrencyCode, note: string) {
    const res = await fetch(`${sellListApiBasePath}/items`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        collectionEntryId: entryId,
        gameSlug,
        ...(price !== undefined && { price, currency }),
        ...(note.trim() && { note: note.trim() }),
      }),
    });
    if (res.ok) {
      const item = await res.json();
      setEntries((prev) =>
        prev.map((e) =>
          e.id === entryId
            ? { ...e, forSale: { itemId: item.id, sellListId: item.sellListId, price: item.price, currency: item.currency, note: item.note } }
            : e
        )
      );
      return true;
    }
    return false;
  }

  async function updateSalePrice(entry: CollectionEntry, price: number | undefined, currency: CurrencyCode, note: string) {
    if (!entry.forSale) return false;
    const res = await fetch(`/api/sell-lists/${entry.forSale.sellListId}/items/${entry.forSale.itemId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        price: price !== undefined ? price : null,
        ...(price !== undefined && { currency }),
        ...(note.trim() && { note: note.trim() }),
      }),
    });
    if (res.ok) {
      const item = await res.json();
      setEntries((prev) =>
        prev.map((e) =>
          e.id === entry.id
            ? { ...e, forSale: { itemId: item.id, sellListId: item.sellListId, price: item.price, currency: item.currency, note: item.note } }
            : e
        )
      );
      return true;
    }
    return false;
  }

  async function unlistFromSale(entry: CollectionEntry) {
    if (!entry.forSale) return false;
    const res = await fetch(`/api/sell-lists/${entry.forSale.sellListId}/items/${entry.forSale.itemId}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, forSale: undefined } : e)));
      return true;
    }
    return false;
  }

  if (loading) {
    return <div className="h-9 w-48 animate-pulse rounded-md bg-muted" />;
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground">{t("cards.collection.label")}</span>
        <Button
          variant="ghost"
          size="sm"
          className="gap-2"
          onClick={() => setExpanded((v) => !v)}
        >
          <span className="font-semibold">{entries.length}</span>
          <span className="text-muted-foreground">
            {t("cards.collection.count", { count: entries.length })}
          </span>
          {expanded ? (
            <ChevronUp className="h-4 w-4" />
          ) : (
            <ChevronDown className="h-4 w-4" />
          )}
        </Button>

        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm" className="gap-1">
              <Plus className="h-4 w-4" />
              {t("cards.collection.actions.add")}
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{t("cards.collection.dialog.title")}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-2">
              <PrintingPicker printings={printings} value={printingId} onChange={setPrintingId} />

              <div className="flex items-center gap-2">
                <Checkbox
                  id="foil"
                  checked={effectiveFoil}
                  disabled={foilLocked}
                  onCheckedChange={(v) => setFoil(!!v)}
                />
                <Label htmlFor="foil">Foil</Label>
              </div>

              <div className="space-y-1">
                <Label htmlFor="language">{t("cards.collection.fields.language")}</Label>
                <div className="flex flex-wrap gap-2">
                  {shownPrimaryLanguages.map((option) => (
                    <Button
                      key={option.code}
                      type="button"
                      variant={language === option.code ? "default" : "outline"}
                      size="sm"
                      onClick={() =>
                        setLanguage(language === option.code ? "" : option.code)
                      }
                    >
                      {option.label}
                    </Button>
                  ))}
                  {shownSecondaryLanguages.length > 0 && (
                    <Select
                      value={shownSecondaryLanguages.some((option) => option.code === language) ? language : ""}
                      onValueChange={(value) => setLanguage(value as LanguageCode)}
                    >
                      <SelectTrigger aria-label={t("cards.collection.fields.otherLanguages")} className="w-[180px]">
                        <SelectValue placeholder={t("cards.collection.fields.otherLanguages")} />
                      </SelectTrigger>
                      <SelectContent>
                        {shownSecondaryLanguages.map((option) => (
                          <SelectItem key={option.code} value={option.code}>
                            {option.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setLanguage("")}
                  >
                    {t("cards.collection.fields.none")}
                  </Button>
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="obtainedAt">{t("cards.collection.fields.obtainedAt")}</Label>
                <Input
                  id="obtainedAt"
                  type="date"
                  value={obtainedAt}
                  onChange={(e) => setObtainedAt(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="acquisitionPrice">{t("cards.collection.fields.acquisitionPrice")}</Label>
                <div className="flex gap-2">
                  <Input
                    id="acquisitionPrice"
                    type="number"
                    min={0}
                    step="0.01"
                    placeholder="ex: 12.50"
                    value={acquisitionPrice}
                    onChange={(e) => setAcquisitionPrice(e.target.value)}
                    className="flex-1"
                  />
                  <Select
                    value={acquisitionCurrency}
                    onValueChange={(value) => setAcquisitionCurrency(value as CurrencyCode)}
                  >
                    <SelectTrigger aria-label={t("cards.collection.fields.currency")} className="w-[120px]">
                      <SelectValue placeholder={t("cards.collection.fields.currency")} />
                    </SelectTrigger>
                    <SelectContent>
                      {CURRENCIES.map((currency) => (
                        <SelectItem key={currency} value={currency}>
                          {currency}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div className="space-y-1">
                <Label>{t("cards.collection.fields.condition")}</Label>
                <Select
                  value={condition}
                  onValueChange={(v) => setCondition(v as Condition)}
                >
                  <SelectTrigger aria-label={t("cards.collection.fields.condition")} className="w-full">
                    <SelectValue placeholder={t("cards.collection.fields.conditionPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {conditionOptions.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor="grade">{t("cards.collection.fields.grade")}</Label>
                <Input
                  id="grade"
                  type="number"
                  min={0}
                  max={10}
                  step={0.5}
                  placeholder="ex: 9.5"
                  value={grade}
                  onChange={(e) => setGrade(e.target.value)}
                />
              </div>

              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setDialogOpen(false)}>
                  {t("cards.collection.actions.cancel")}
                </Button>
                <Button type="button" onClick={addCard} disabled={adding}>
                  {adding ? t("cards.collection.actions.adding") : t("cards.collection.actions.add")}
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {expanded && (
        <div className="border rounded-lg divide-y">
          {entries.length === 0 ? (
            <p className="text-sm text-muted-foreground p-3">
              {t("cards.collection.empty")}
            </p>
          ) : (
            entries.map((entry, i) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-center justify-between p-3 gap-2"
              >
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">#{i + 1}</span>
                  {entry.language && (
                    <Badge variant="secondary">
                      {languageOptions.find((option) => option.code === entry.language)?.label ??
                        entry.language}
                    </Badge>
                  )}
                  {entry.foil && <Badge variant="secondary">{t("cards.collection.badges.foil")}</Badge>}
                  {entry.printingName && <Badge variant="secondary">{entry.printingName}</Badge>}
                  {entry.condition && (
                    <Badge variant="outline">{entry.condition}</Badge>
                  )}
                  {entry.grade !== undefined && (
                    <Badge variant="outline">
                      {t("cards.collection.badges.grade", { grade: entry.grade })}
                    </Badge>
                  )}
                  {entry.obtainedAt && (
                    <Badge variant="outline">
                      {t("cards.collection.badges.obtainedAt", { date: DateTime.fromISO(entry.obtainedAt).setLocale(locale).toLocaleString(DateTime.DATE_FULL) })}
                    </Badge>
                  )}
                  {entry.acquisitionPrice !== undefined && (
                    <Badge variant="outline">
                      {new Intl.NumberFormat(locale === "en" ? "en-US" : "fr-FR", {
                        style: "currency",
                        currency: entry.acquisitionCurrency ?? "EUR",
                      }).format(entry.acquisitionPrice)}
                    </Badge>
                  )}
                  {!entry.foil &&
                    !entry.printingName &&
                    !entry.language &&
                    !entry.condition &&
                    entry.grade === undefined &&
                    entry.obtainedAt === undefined &&
                    entry.acquisitionPrice === undefined && (
                      <span className="text-muted-foreground">{t("cards.collection.badges.standard")}</span>
                    )}
                  {entry.borrowedBy && (
                    <Badge className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400">
                      <HandHelping className="h-3 w-3" />
                      {entry.loan
                        ? tLoans("lentSince", {
                            name: entry.borrowedBy,
                            date: DateTime.fromISO(entry.loan.lentAt).setLocale(locale).toLocaleString(DateTime.DATE_MED),
                          })
                        : t("cards.collection.badges.borrowedBy", { name: entry.borrowedBy })}
                    </Badge>
                  )}
                  {entry.loan?.dueAt && (
                    <Badge variant="outline">
                      {tLoans("dueOn", {
                        date: DateTime.fromISO(entry.loan.dueAt).setLocale(locale).toLocaleString(DateTime.DATE_MED),
                      })}
                    </Badge>
                  )}
                  {entry.forSale && (
                    <Badge className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400">
                      <Tag className="h-3 w-3" />
                      {entry.forSale.price !== undefined
                        ? t("cards.collection.badges.forSale", {
                            price: new Intl.NumberFormat(locale === "en" ? "en-US" : "fr-FR", {
                              style: "currency",
                              currency: entry.forSale.currency,
                            }).format(entry.forSale.price),
                          })
                        : t("cards.collection.badges.forSaleNoPrice")}
                    </Badge>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  {entry.borrowedBy ? (
                    <>
                      {entry.loan?.borrowerUserId && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0"
                          disabled={busy}
                          onClick={() => void remindBorrower(entry)}
                          aria-label={tLoans("remind")}
                          title={tLoans("remind")}
                        >
                          <BellRing className="h-4 w-4" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 text-amber-600 hover:text-amber-600"
                        disabled={busy}
                        onClick={() => void returnEntry(entry)}
                        aria-label={tLoans("returned")}
                        title={tLoans("returned")}
                      >
                        <Undo2 className="h-4 w-4" />
                      </Button>
                    </>
                  ) : (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 shrink-0"
                      disabled={Boolean(entry.forSale)}
                      onClick={() => setLendTarget(entry)}
                      aria-label={tLoans("lend")}
                      title={entry.forSale ? tLoans("forSaleNoLend") : tLoans("lend")}
                    >
                      <HandHelping className="h-4 w-4" />
                    </Button>
                  )}
                  <SellPopover
                    entry={entry}
                    onList={(price, currency, note) =>
                      entry.forSale
                        ? updateSalePrice(entry, price, currency, note)
                        : listForSale(entry.id, price, currency, note)
                    }
                    onUnlist={() => unlistFromSale(entry)}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                    onClick={() => removeEntry(entry.id)}
                    aria-label={t("cards.collection.actions.remove")}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      )}
      {lendTarget && (
        <LendDialog
          open
          onOpenChange={(open) => !open && setLendTarget(null)}
          itemType="card"
          entryId={lendTarget.id}
          name={cardName}
          image={image}
          detail={entryDetail(lendTarget)}
          gameSlug={gameSlug}
          playGroupId={playGroupId}
          onLent={() => setReloadKey((key) => key + 1)}
        />
      )}
    </div>
  );
}

function SellPopover({
  entry,
  onList,
  onUnlist,
}: {
  entry: CollectionEntry;
  onList: (price: number | undefined, currency: CurrencyCode, note: string) => Promise<boolean> | boolean;
  onUnlist: () => Promise<boolean> | boolean;
}) {
  const t = useTranslations("Games");
  const tLoans = useTranslations("Loans");
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState(entry.forSale?.price !== undefined ? String(entry.forSale.price) : "");
  const [currency, setCurrency] = useState<CurrencyCode>(entry.forSale?.currency ?? "EUR");
  const [note, setNote] = useState(entry.forSale?.note ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next) {
      setPrice(entry.forSale?.price !== undefined ? String(entry.forSale.price) : "");
      setCurrency(entry.forSale?.currency ?? "EUR");
      setNote(entry.forSale?.note ?? "");
      setError(null);
    }
  }

  async function handleList() {
    const trimmedPrice = price.trim();
    let parsedPrice: number | undefined;
    if (trimmedPrice) {
      parsedPrice = parseFloat(trimmedPrice);
      if (isNaN(parsedPrice) || parsedPrice < 0) return;
    }
    setSaving(true);
    setError(null);
    try {
      const ok = await onList(parsedPrice, currency, note);
      if (ok) {
        setOpen(false);
      } else {
        setError(t("cards.collection.sell.error"));
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleUnlist() {
    setSaving(true);
    setError(null);
    try {
      const ok = await onUnlist();
      if (ok) {
        setOpen(false);
      } else {
        setError(t("cards.collection.sell.error"));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className={`h-8 w-8 shrink-0 ${entry.forSale ? "text-emerald-600 hover:text-emerald-600" : ""}`}
          disabled={Boolean(entry.borrowedBy) && !entry.forSale}
          aria-label={t("cards.collection.actions.sell")}
          title={entry.borrowedBy && !entry.forSale ? tLoans("lentNoSale") : t("cards.collection.actions.sell")}
        >
          <Tag className="h-4 w-4" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="end">
        <div className="space-y-3">
          <p className="text-sm font-medium">{t("cards.collection.sell.title")}</p>
          <div className="flex gap-2">
            <Input aria-label={t("cards.collection.sell.price")}
              type="number"
              min={0}
              step="0.01"
              placeholder={t("cards.collection.sell.price")}
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              className="h-8 flex-1"
            />
            <Select value={currency} onValueChange={(v) => setCurrency(v as CurrencyCode)}>
              <SelectTrigger aria-label={t("cards.collection.fields.currency")} className="h-8 w-[90px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Input aria-label={t("cards.collection.sell.note")}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("cards.collection.sell.note")}
            className="h-8"
          />
          {error && <p className="text-xs text-destructive">{error}</p>}
          <div className="flex justify-end gap-2">
            {entry.forSale && (
              <Button type="button" variant="ghost" size="sm" className="gap-1" disabled={saving} onClick={handleUnlist}>
                <X className="size-3.5" />
                {t("cards.collection.actions.unlist")}
              </Button>
            )}
            <Button type="button" size="sm" disabled={saving} onClick={handleList}>
              {saving && <Loader2 className="mr-1.5 size-3.5 animate-spin" />}
              {entry.forSale ? t("cards.collection.sell.update") : t("cards.collection.sell.submit")}
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
