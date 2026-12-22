"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useRouter } from "@/i18n/navigation.ts";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  ArrowLeft,
  Check,
  Clipboard,
  Download,
  Globe,
  Link as LinkIcon,
  Loader2,
  Lock,
  Minus,
  PackageCheck,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { formatWishlistLine } from "@/lib/wishlists/export.ts";
import type { WishlistCardnexusOrder } from "@/lib/wishlists/cardnexus-order.ts";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { SearchableSelect } from "@/components/ui/searchable-select.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog.tsx";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog.tsx";
import ReportButton from "@/components/ReportButton.tsx";
import PrintingPicker from "@/components/PrintingPicker.tsx";
import CardImage from "@/components/cards/CardImage.tsx";
import { resolvePrinting } from "@/lib/cards/printings.ts";
import type { CardPrinting } from "@/lib/types/card.ts";
import type { Wishlist, WishlistItem, WishlistVisibility } from "@/lib/types/Wishlist.ts";
import { SUBSCRIPTION_PLANS } from "@/lib/constants/subscription-plans.ts";
import type { PaginatedWishlistItems, WishlistOwnerInfo } from "@/lib/db/wishlists.ts";
import type { Game } from "@/lib/types/Game.ts";
import type { BoosterCard } from "@/lib/types/booster.ts";
import { UserBadges } from "@/components/UserBadges.tsx";
import { BackLink } from "@/components/navigation/BackLink.tsx";
import { CardSearchInput } from "@/components/cards/CardSearchInput.tsx";
import { SearchTokenChips } from "@/components/cards/SearchTokenChips.tsx";
import { buildSearchFields, parseSearchSyntax } from "@/lib/cards/search-syntax.ts";
import { OWNED_FIELD } from "@/lib/collection/query.ts";
import RichTextEditor from "@/components/rich-text/RichTextEditor";
import RichText from "@/components/rich-text/RichText";

/** Le palier mis en avant : le moins cher qui ouvre la gestion avancée. */
const UNLOCKING_PLAN_LABEL = SUBSCRIPTION_PLANS.expert.label;

const VISIBILITY_ICONS: Record<WishlistVisibility, React.ReactNode> = {
  private: <Lock className="size-3.5" />,
  unlisted: <LinkIcon className="size-3.5" />,
  public: <Globe className="size-3.5" />,
};

type SearchCard = BoosterCard & { type?: string; printings?: CardPrinting[] };

export default function WishlistDetailClient({
  wishlist: initialWishlist,
  initialItems,
  canEdit,
  readOnly,
  games,
  isLoggedIn,
  ownerInfo,
  cardnexusOrder: initialCardnexusOrder,
}: {
  wishlist: Wishlist;
  initialItems: PaginatedWishlistItems;
  canEdit: boolean;
  /**
   * La liste est consultable mais verrouillée faute de gestion avancée. Distinct
   * de `!canEdit`, qui couvre aussi le simple visiteur : celui-ci n'a que faire
   * d'une invitation à s'abonner.
   */
  readOnly: boolean;
  games: Game[];
  isLoggedIn: boolean;
  ownerInfo: WishlistOwnerInfo | null;
  /** Le lien pour commander la liste sur CardNexus, calculé au rendu ; l'écran le suit ensuite. */
  cardnexusOrder: WishlistCardnexusOrder;
}) {
  const t = useTranslations("Wishlists");
  const tSelect = useTranslations("SearchableSelect");
  const router = useRouter();

  const [wishlist, setWishlist] = useState(initialWishlist);
  const [cardnexusOrder, setCardnexusOrder] = useState(initialCardnexusOrder);
  const [items, setItems] = useState(initialItems.items);
  const [total, setTotal] = useState(initialItems.total);
  const [page, setPage] = useState(initialItems.page);
  const [totalPages, setTotalPages] = useState(initialItems.totalPages);
  const [gamesFacet, setGamesFacet] = useState(initialItems.games);
  const [typesFacet, setTypesFacet] = useState(initialItems.types);
  // Une liste mêle plusieurs jeux : seuls les champs communs s'y appliquent,
  // le type et le nombre d'exemplaires possédés.
  const searchFields = useMemo(
    () => buildSearchFields([], { types: typesFacet }, isLoggedIn ? [{ key: OWNED_FIELD, kind: "number", min: 0, max: 4 }] : []),
    [typesFacet, isLoggedIn]
  );
  const searchFieldsRef = useRef(searchFields);
  searchFieldsRef.current = searchFields;

  const [search, setSearch] = useState("");
  const [gameFilter, setGameFilter] = useState("all");
  // Une liste mêle cartes et produits : on peut n'en regarder qu'une sorte.
  const [kindFilter, setKindFilter] = useState<"all" | "card" | "product">("all");
  // Le type ne se choisit plus dans une liste : c'est un token de la saisie.
  const typeFilter = "all";
  const [ownedOnly, setOwnedOnly] = useState(false);
  const [minOwned, setMinOwned] = useState(1);
  const [loading, setLoading] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const initializedRef = useRef(false);

  /**
   * Le lien de commande porte la liste entière, et la liste vient de changer :
   * il est redemandé plutôt que recomposé ici, les produits CardNexus ne se
   * lisant qu'en base. Un échec laisse le lien précédent — un panier d'un
   * souhait en retard vaut mieux que pas de bouton.
   */
  const refreshCardnexusOrder = useCallback(async () => {
    try {
      const res = await fetch(`/api/wishlists/${wishlist.id}/cardnexus-order`);
      if (!res.ok) return;
      setCardnexusOrder(await res.json());
    } catch (error) {
      console.error("Failed to refresh the CardNexus order:", error);
    }
  }, [wishlist.id]);

  const fetchItems = useCallback(
    async (opts: {
      search: string;
      gameId: string;
      kind: "all" | "card" | "product";
      type: string;
      page: number;
      ownedOnly: boolean;
      minOwned: number;
    }) => {
      setLoading(true);
      try {
        // La saisie suit la syntaxe commune des barres de cartes : `type:Unit`
        // et `owned>=2` y valent les filtres de la liste, le reste est le nom.
        const parsed = parseSearchSyntax(opts.search, searchFieldsRef.current);
        const ownedMin = parsed.criteria.ranges[OWNED_FIELD]?.min;
        const params = new URLSearchParams({ page: String(opts.page), limit: "48" });
        if (parsed.text.trim()) params.set("search", parsed.text.trim());
        if (opts.gameId !== "all") params.set("gameId", opts.gameId);
        if (opts.kind !== "all") params.set("itemType", opts.kind);
        if (parsed.type) params.set("type", parsed.type);
        else if (opts.type !== "all") params.set("type", opts.type);
        if (ownedMin !== undefined && ownedMin > 0) params.set("minOwned", String(ownedMin));
        else if (opts.ownedOnly) params.set("minOwned", String(opts.minOwned));

        const res = await fetch(`/api/wishlists/${wishlist.id}/items?${params.toString()}`);
        if (!res.ok) return;
        const data: PaginatedWishlistItems = await res.json();
        setItems(data.items);
        setTotal(data.total);
        setPage(data.page);
        setTotalPages(data.totalPages);
        setGamesFacet(data.games);
        setTypesFacet(data.types);
      } finally {
        setLoading(false);
      }
    },
    [wishlist.id]
  );

  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      return;
    }
    const delay = search.trim() ? 300 : 0;
    const timer = window.setTimeout(() => {
      void fetchItems({ search, gameId: gameFilter, kind: kindFilter, type: typeFilter, page: 1, ownedOnly, minOwned });
    }, delay);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, gameFilter, kindFilter, typeFilter, ownedOnly, minOwned]);

  const goToPage = (next: number) => {
    if (next < 1 || next > totalPages || loading) return;
    void fetchItems({ search, gameId: gameFilter, kind: kindFilter, type: typeFilter, page: next, ownedOnly, minOwned });
  };

  async function handleRemove(item: WishlistItem) {
    setBusyItemId(item.id);
    try {
      const res = await fetch(`/api/wishlists/${wishlist.id}/items/${item.id}`, { method: "DELETE" });
      if (!res.ok) {
        toast.error(t("errors.removeItem"));
        return;
      }
      setItems((prev) => prev.filter((i) => i.id !== item.id));
      setTotal((prev) => prev - 1);
      void refreshCardnexusOrder();
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleQuantityChange(item: WishlistItem, quantity: number) {
    if (quantity < 1) return;
    setBusyItemId(item.id);
    try {
      const res = await fetch(`/api/wishlists/${wishlist.id}/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ quantity }),
      });
      if (!res.ok) {
        toast.error(t("errors.updateItem"));
        return;
      }
      setItems((prev) => prev.map((i) => (i.id === item.id ? { ...i, quantity } : i)));
      void refreshCardnexusOrder();
    } finally {
      setBusyItemId(null);
    }
  }

  function handleItemAdded(item: WishlistItem) {
    setItems((prev) => [item, ...prev]);
    setTotal((prev) => prev + 1);
    setGamesFacet((prev) =>
      prev.some((g) => g.gameId === item.gameId) ? prev : [...prev, { gameId: item.gameId, gameName: item.gameName, gameSlug: item.gameSlug }]
    );
    void refreshCardnexusOrder();
  }

  return (
    <div className="space-y-6">
      <BackLink
        href={wishlist.ownerType === "playGroup" ? `/play-groups/${wishlist.ownerId}/wishlists` : "/wishlists"}
        className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        label={t("detail.back")}
      >
        <ArrowLeft className="size-4" />
      </BackLink>

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-3xl font-bold tracking-tight">{wishlist.name}</h1>
            <Badge variant="outline" className="gap-1">
              {VISIBILITY_ICONS[wishlist.visibility]}
              {t(`visibility.${wishlist.visibility}`)}
            </Badge>
          </div>
          {ownerInfo && (
            <span className="flex flex-wrap items-center gap-1.5">
              <Link href={ownerInfo.href} className="text-sm text-muted-foreground hover:text-foreground hover:underline w-fit">
                {t(wishlist.ownerType === "playGroup" ? "detail.ownerGroup" : "detail.ownerUser", { name: ownerInfo.label })}
              </Link>
              <UserBadges badges={ownerInfo.badges} />
            </span>
          )}
          {wishlist.description && <RichText markdown={wishlist.description} size="base" inheritColor className="text-muted-foreground" />}
          {readOnly && (
            <p className="flex flex-wrap items-center gap-2 rounded-md border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
              <Lock className="size-4 shrink-0" />
              {t("detail.readOnly")}
              <Link href="/pricing" className="font-medium underline underline-offset-2">
                {t("detail.readOnlyLink", { plan: UNLOCKING_PLAN_LABEL })}
              </Link>
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5 sm:items-end">
          {/* Cinq contrôles, dont quatre au libellé long : sans repli, la barre
              pousse la page hors de l'écran sur un téléphone. */}
          <div className="flex flex-wrap items-center gap-2">
            <BuyOnCardnexusButton order={cardnexusOrder} />
            <ExportWishlistDialog wishlistId={wishlist.id} />
            {canEdit && (
              <>
                <EditWishlistDialog wishlist={wishlist} onSaved={setWishlist} />
                <AddItemDialog wishlistId={wishlist.id} games={games} onAdded={handleItemAdded} />
              </>
            )}
            {/* La suppression reste offerte sur une liste verrouillée : c'est la
                seule façon de repasser sous la limite, et garder une liste dont on
                ne peut plus rien faire ni se défaire serait une impasse. */}
            {(canEdit || readOnly) && (
              <DeleteWishlistButton wishlist={wishlist} onDeleted={() => router.push(wishlist.ownerType === "playGroup" ? `/play-groups/${wishlist.ownerId}/wishlists` : "/wishlists")} />
            )}
            <ReportButton contentType="wishlist" contentId={wishlist.id} />
          </div>
          {/* Ce que le panier couvre, et que le lien est affilié : une mention
              qu'on lit sans survoler, un téléphone n'ayant pas de survol. */}
          {cardnexusOrder.url && (
            <p className="text-xs text-muted-foreground sm:text-right">
              {t("cardnexus.hint", { matched: cardnexusOrder.matched, total: cardnexusOrder.total })}
            </p>
          )}
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="relative flex-1">
          <CardSearchInput
            value={search}
            onChange={setSearch}
            fields={searchFields}
            placeholder={t("detail.searchPlaceholder")}
            openOnFocus={false}
            className="h-9 w-full pl-9"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label={t("detail.kind.label")} className="flex flex-wrap items-center gap-1 rounded-lg border bg-muted/40 p-1">
            {(["all", "card", "product"] as const).map((kind) => (
              <Button
                key={kind}
                type="button"
                size="sm"
                variant={kindFilter === kind ? "default" : "ghost"}
                className="h-7"
                aria-pressed={kindFilter === kind}
                onClick={() => setKindFilter(kind)}
              >
                {t(`detail.kind.${kind}`)}
              </Button>
            ))}
          </div>
          {gamesFacet.length > 0 && (
            <SearchableSelect
              label={tSelect("game")}
              value={gameFilter}
              onValueChange={setGameFilter}
              allLabel={t("detail.allGames")}
              options={gamesFacet.map((g) => ({ value: g.gameId, label: g.gameName ?? g.gameId }))}
              className="w-[160px]"
            />
          )}
          {isLoggedIn && (
            <div className="flex items-center gap-2 rounded-lg border bg-muted/40 p-1.5">
              <Button
                type="button"
                variant={ownedOnly ? "default" : "outline"}
                size="sm"
                className="h-7 gap-1.5"
                onClick={() => setOwnedOnly((v) => !v)}
              >
                <PackageCheck className="size-3.5" />
                {t("detail.ownedOnly")}
              </Button>
              {ownedOnly && (
                <div className="flex items-center gap-1.5 pr-1 text-sm">
                  <Label htmlFor="min-owned" className="text-xs text-muted-foreground">
                    {t("detail.minOwned")}
                  </Label>
                  <Input
                    id="min-owned"
                    type="number"
                    min={1}
                    max={99}
                    value={minOwned}
                    onChange={(e) => setMinOwned(Math.max(1, parseInt(e.target.value, 10) || 1))}
                    className="h-7 w-16 px-2"
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
      <SearchTokenChips value={search} onChange={setSearch} fields={searchFields} />

      <div className="flex min-h-5 items-center justify-between text-sm text-muted-foreground">
        <span>{t("detail.results", { count: total })}</span>
        {loading ? <Loader2 className="size-4 animate-spin" /> : null}
      </div>

      {items.length === 0 && !loading ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed py-16 text-center">
          <SlidersHorizontal className="size-8 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">{t("detail.noResults")}</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {items.map((item) => (
            <div key={item.id} className="flex flex-col overflow-hidden rounded-xl border bg-card">
              <div className="relative aspect-[3/4] w-full overflow-hidden bg-muted">
                <CardImage
                  src={item.image}
                  alt={item.name}
                  orientation={item.orientation}
                  frame="3/4"
                  loading="lazy"
                  className="absolute inset-0 h-full w-full object-cover"
                />
                {item.gameName && (
                  <span className="absolute left-1.5 top-1.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                    {item.gameName}
                  </span>
                )}
                {isLoggedIn && (item.ownedQuantity ?? 0) > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex items-center gap-1 rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white shadow">
                    <PackageCheck className="size-3" />×{item.ownedQuantity}
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col gap-2 p-2">
                <div className="min-w-0">
                  <Link
                    href={wishItemHref(item)}
                    className="block truncate text-sm font-medium leading-tight hover:underline"
                    title={item.name}
                  >
                    {item.name}
                  </Link>
                  <p className="truncate text-xs text-muted-foreground">
                    {item.itemType === "product"
                      ? [
                          t("detail.product"),
                          item.anyLanguage ? t("detail.anyLanguage") : item.language,
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : `${item.setCode} #${item.collectorNumber}`}
                  </p>
                  {item.printingName && (
                    <p className="truncate text-xs font-medium text-amber-600 dark:text-amber-400" title={item.printingName}>
                      {item.printingName}
                    </p>
                  )}
                  {isLoggedIn && item.ownedQuantity !== undefined && (
                    <p
                      className={`text-xs font-medium ${
                        item.ownedQuantity > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground"
                      }`}
                    >
                      {item.ownedQuantity > 0
                        ? t("detail.ownedCount", { count: item.ownedQuantity })
                        : t("detail.notOwned")}
                    </p>
                  )}
                  {item.circle && (
                    <Link
                      href={wishItemHref(item)}
                      className={`block truncate text-xs hover:underline ${
                        item.circle.available > 0 ? "text-sky-700 dark:text-sky-400" : "text-muted-foreground"
                      }`}
                    >
                      {item.circle.available > 0
                        ? t("detail.circleAvailable", { owners: item.circle.owners, available: item.circle.available })
                        : t("detail.circleOwners", { owners: item.circle.owners })}
                    </Link>
                  )}
                </div>
                {canEdit ? (
                  <div className="mt-auto flex flex-wrap items-center gap-1">
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="size-7"
                      disabled={busyItemId === item.id || item.quantity <= 1}
                      onClick={() => handleQuantityChange(item, item.quantity - 1)}
                      aria-label={t("detail.decreaseQuantity")}
                    >
                      <Minus className="size-3.5" />
                    </Button>
                    <span className="flex-1 text-center text-sm font-semibold tabular-nums">{item.quantity}</span>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="size-7"
                      disabled={busyItemId === item.id}
                      onClick={() => handleQuantityChange(item, item.quantity + 1)}
                      aria-label={t("detail.increaseQuantity")}
                    >
                      <Plus className="size-3.5" />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon-sm"
                      className="size-7 text-destructive hover:text-destructive"
                      disabled={busyItemId === item.id}
                      onClick={() => handleRemove(item)}
                      aria-label={t("detail.removeItem")}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                ) : (
                  <p className="mt-auto text-xs text-muted-foreground">{t("detail.quantityWanted", { count: item.quantity })}</p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-4">
          <Button variant="outline" size="sm" disabled={page === 1 || loading} onClick={() => goToPage(page - 1)}>
            {t("detail.previous")}
          </Button>
          <span className="text-sm text-muted-foreground">{t("detail.pageOf", { page, totalPages })}</span>
          <Button variant="outline" size="sm" disabled={page === totalPages || loading} onClick={() => goToPage(page + 1)}>
            {t("detail.next")}
          </Button>
        </div>
      )}
    </div>
  );
}

/** Fiche du souhait : la carte, ou le produit dans le catalogue de son jeu. */
function wishItemHref(item: WishlistItem): string {
  const game = item.gameSlug ?? item.gameId;
  return item.itemType === "product" && item.productId
    ? `/games/${game}/products?product=${encodeURIComponent(item.productId)}`
    : `/games/${game}/cards/${encodeURIComponent(item.cardId)}`;
}

/**
 * « Acheter sur CardNexus » : un lien, pas une action — le panier s'ouvre chez
 * CardNexus, dans un autre onglet, par le lien affilié de Joutes (cf.
 * `lib/wishlists/cardnexus-order.ts`). Rien n'est affiché quand aucun souhait
 * n'a de produit là-bas : un bouton vers un panier vide n'aide personne.
 */
function BuyOnCardnexusButton({ order }: { order: WishlistCardnexusOrder }) {
  const t = useTranslations("Wishlists");

  if (!order.url) {
    return null;
  }

  return (
    <Button asChild variant="outline" size="sm" className="gap-1.5">
      <a href={order.url} target="_blank" rel="noopener noreferrer sponsored">
        <ShoppingCart className="size-3.5" />
        {t("cardnexus.buy")}
      </a>
    </Button>
  );
}

function ExportWishlistDialog({ wishlistId }: { wishlistId: string }) {
  const t = useTranslations("Wishlists");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState("");
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  /**
   * La liste se lit page à page. Une page manquante emporte tout l'export :
   * s'arrêter là où la lecture a échoué rendrait une liste tronquée qui a
   * l'air complète, et c'est celle-là qu'on copierait. Rien n'est retenu non
   * plus (`loaded`), pour que rouvrir la modale réessaie.
   */
  async function loadText() {
    setLoading(true);
    setFailed(false);
    try {
      const lines: string[] = [];
      let page = 1;
      let totalPages = 1;
      do {
        const res = await fetch(`/api/wishlists/${wishlistId}/items?page=${page}&limit=96`);
        if (!res.ok) throw new Error(`La liste a répondu ${res.status}`);
        const data: PaginatedWishlistItems = await res.json();
        for (const item of data.items) {
          lines.push(formatWishlistLine(item));
        }
        totalPages = data.totalPages;
        page += 1;
      } while (page <= totalPages);
      setText(lines.join("\n"));
      setLoaded(true);
    } catch (error) {
      console.error("Failed to load the wishlist export:", error);
      setText("");
      setFailed(true);
      toast.error(t("export.error"));
    } finally {
      setLoading(false);
    }
  }

  function handleOpenChange(next: boolean) {
    setOpen(next);
    if (next && !loaded) void loadText();
  }

  async function handleCopy() {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    toast.success(t("export.copied"));
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Download className="size-3.5" />
          {t("export.trigger")}
        </Button>
      </DialogTrigger>
      {/* Bornée à l'écran : la liste fait la taille des souhaits, et la zone de
          texte suivrait sa hauteur sans limite — la modale débordait alors par
          le haut et par le bas, hors d'atteinte. */}
      <DialogContent className="flex max-h-[85dvh] flex-col">
        <DialogHeader>
          <DialogTitle>{t("export.title")}</DialogTitle>
          <DialogDescription>{t("export.description")}</DialogDescription>
        </DialogHeader>
        <div className="flex min-h-0 flex-col gap-3 pt-2">
          {loading ? (
            <div className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              {t("addToWishlist.loading")}
            </div>
          ) : failed ? (
            /* Une liste vide et une liste qu'on n'a pas pu lire ne se
               ressemblent que sur l'écran qui les confond. */
            <div className="flex flex-col items-center gap-3 p-8 text-center">
              <p className="text-sm text-muted-foreground">{t("export.error")}</p>
              <Button variant="outline" size="sm" onClick={() => void loadText()}>
                {t("export.retry")}
              </Button>
            </div>
          ) : (
            <>
              <Textarea aria-label={t("export.title")}
                readOnly
                value={text}
                rows={12}
                placeholder={t("export.empty")}
                className="field-sizing-fixed max-h-[55dvh] min-h-0 font-mono text-sm"
                onFocus={(e) => e.target.select()}
              />
              <div className="flex justify-end">
                <Button onClick={handleCopy} disabled={!text} className="gap-1.5">
                  {copied ? <Check className="size-4" /> : <Clipboard className="size-4" />}
                  {t("export.copy")}
                </Button>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function EditWishlistDialog({ wishlist, onSaved }: { wishlist: Wishlist; onSaved: (w: Wishlist) => void }) {
  const t = useTranslations("Wishlists");
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(wishlist.name);
  const [description, setDescription] = useState(wishlist.description ?? "");
  const [visibility, setVisibility] = useState<WishlistVisibility>(wishlist.visibility);
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    setSaving(true);
    try {
      const res = await fetch(`/api/wishlists/${wishlist.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          description: description.trim() || undefined,
          visibility,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || t("errors.update"));
        return;
      }
      const updated: Wishlist = await res.json();
      onSaved(updated);
      setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Pencil className="size-3.5" />
          {t("detail.editSettings")}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("edit.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div className="space-y-1">
            <Label htmlFor="edit-name">{t("form.name")}</Label>
            <Input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="edit-description">{t("form.description")}</Label>
            <RichTextEditor
              id="edit-description"
              variant="compact"
              value={description}
              onChange={setDescription}
              maxLength={2000}
              rows={3}
            />
          </div>
          <div className="space-y-1">
            <Label>{t("form.visibility")}</Label>
            <Select value={visibility} onValueChange={(v) => setVisibility(v as WishlistVisibility)}>
              <SelectTrigger aria-label={t("form.visibility")} className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="private">{t("visibility.private")}</SelectItem>
                <SelectItem value="unlisted">{t("visibility.unlisted")}</SelectItem>
                <SelectItem value="public">{t("visibility.public")}</SelectItem>
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{t(`visibility.${visibility}Hint`)}</p>
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="ghost" onClick={() => setOpen(false)} disabled={saving}>
            {t("form.cancel")}
          </Button>
          <Button onClick={handleSave} disabled={saving || !name.trim()}>
            {saving && <Loader2 className="mr-2 size-4 animate-spin" />}
            {t("edit.submit")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DeleteWishlistButton({ wishlist, onDeleted }: { wishlist: Wishlist; onDeleted: () => void }) {
  const t = useTranslations("Wishlists");
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    setDeleting(true);
    try {
      const res = await fetch(`/api/wishlists/${wishlist.id}`, { method: "DELETE" });
      if (!res.ok) {
        toast.error(t("errors.delete"));
        return;
      }
      onDeleted();
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5 text-destructive hover:text-destructive" disabled={deleting}>
          <Trash2 className="size-3.5" />
          {t("card.delete")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("delete.title")}</AlertDialogTitle>
          <AlertDialogDescription>{t("delete.description", { name: wishlist.name })}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("form.cancel")}</AlertDialogCancel>
          <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
            {t("delete.confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function AddItemDialog({
  wishlistId,
  games,
  onAdded,
}: {
  wishlistId: string;
  games: Game[];
  onAdded: (item: WishlistItem) => void;
}) {
  const t = useTranslations("Wishlists");
  const [open, setOpen] = useState(false);
  const [gameSlug, setGameSlug] = useState(games[0]?.slug ?? "");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchCard[]>([]);
  const [searching, setSearching] = useState(false);
  const [addingCardId, setAddingCardId] = useState<string | null>(null);
  // Variante choisie par carte affichée ; vide = version de base.
  const [printingByCardId, setPrintingByCardId] = useState<Record<string, string>>({});

  async function handleSearch() {
    if (!gameSlug) return;
    setSearching(true);
    try {
      const params = new URLSearchParams({ searchQuery: query, limit: "24" });
      const res = await fetch(`/api/games/${gameSlug}/cards?${params.toString()}`);
      if (!res.ok) {
        setResults([]);
        return;
      }
      const data = await res.json();
      setResults(Array.isArray(data.cards) ? data.cards : []);
    } finally {
      setSearching(false);
    }
  }

  async function handleAdd(card: SearchCard) {
    setAddingCardId(card.id);
    const printing = resolvePrinting(card, printingByCardId[card.id] || undefined);
    try {
      const res = await fetch(`/api/wishlists/${wishlistId}/items`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gameSlug,
          cardId: card.id,
          name: card.name,
          setCode: card.setCode,
          collectorNumber: String(card.collectorNumber ?? ""),
          image: printing.image ?? card.image,
          type: card.type,
          ...(printing.printingId !== undefined && {
            printingId: printing.printingId,
            printingName: printing.printingName,
          }),
          ...(printing.foil && { foil: true }),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast.error(data.error || t("errors.addItem"));
        return;
      }
      const item: WishlistItem = await res.json();
      onAdded(item);
      toast.success(t("addItem.added", { name: card.name }));
    } finally {
      setAddingCardId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" className="gap-1.5">
          <Plus className="size-3.5" />
          {t("addItem.trigger")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-2xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("addItem.title")}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4 pt-2">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={gameSlug} onValueChange={setGameSlug}>
              <SelectTrigger aria-label={t("addItem.selectGame")} className="w-full sm:w-[180px]">
                <SelectValue placeholder={t("addItem.selectGame")} />
              </SelectTrigger>
              <SelectContent>
                {games.map((g) => (
                  <SelectItem key={g.id} value={g.slug ?? g.id}>
                    {g.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <div className="relative flex-1">
              <Input aria-label={t("addItem.searchPlaceholder")}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleSearch()}
                placeholder={t("addItem.searchPlaceholder")}
              />
            </div>
            <Button onClick={handleSearch} disabled={searching || !gameSlug} className="gap-1.5">
              {searching ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />}
              {t("addItem.search")}
            </Button>
          </div>

          {results.length > 0 && (
            <div className="grid max-h-[50vh] grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-3">
              {results.map((card) => (
                <div key={card.id} className="flex flex-col overflow-hidden rounded-lg border">
                  <div className="relative aspect-[3/4] w-full bg-muted">
                    <CardImage
                      src={card.image}
                      alt={card.name}
                      orientation={card.orientation}
                      frame="3/4"
                      loading="lazy"
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  </div>
                  <div className="flex flex-col gap-1 p-1.5">
                    <p className="truncate text-xs font-medium" title={card.name}>
                      {card.name}
                    </p>
                    <PrintingPicker
                      printings={card.printings}
                      value={printingByCardId[card.id] ?? ""}
                      onChange={(value) => setPrintingByCardId((prev) => ({ ...prev, [card.id]: value }))}
                      id={`wishlist-add-printing-${card.id}`}
                    />
                    <Button
                      size="sm"
                      className="h-7 gap-1 text-xs"
                      disabled={addingCardId === card.id}
                      onClick={() => handleAdd(card)}
                    >
                      {addingCardId === card.id ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Plus className="size-3" />
                      )}
                      {t("addItem.add")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
