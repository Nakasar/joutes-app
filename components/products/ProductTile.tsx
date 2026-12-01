"use client";

import Image from "next/image";
import { useLocale, useTranslations } from "next-intl";
import { BookOpen, Boxes, Clock, Minus, Package, PackageCheck, PackageOpen, Plus, Star, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { suggestsRedundantPurchase, type ProductOwnership } from "@/lib/collection/product-ownership";
import type { ProductProfile } from "@/lib/products/profile";
import { formatRange, type AnnouncedRange } from "@/lib/products/editor-info";
import type { CommunityStats, TrackingStatus } from "@/lib/products/tracking";

export type TileProduct = {
  id: string;
  name: string;
  kind: string;
  setCode?: string;
  edition?: string;
  /** Langue de l'impression d'un livre (`FR`, `EN`). */
  lang?: string;
  /** Variante d'un ouvrage (« Collector ») ; absente pour l'impression standard. */
  variant?: string;
  image?: string;
  quantity: number;
  content: { owned: number; total: number; complete: boolean };
  /** Durée et joueurs annoncés par l'éditeur (#457). */
  announced?: { sessions?: AnnouncedRange; hours?: AnnouncedRange; players?: AnnouncedRange };
  /** Mon suivi du titre (#460). */
  tracking?: { status: TrackingStatus; adventure: boolean; partsDone?: number; partsTotal?: number };
  /** « Sur Joutes ». */
  community?: Pick<CommunityStats, "members" | "rating" | "minutes" | "sessions">;
};

/**
 * Tuile d'un produit.
 *
 * Trois états se lisent d'un coup d'œil, et ils ne disent pas la même chose :
 *
 *  - **possédé** — anneau émeraude et pastille `×n`, comme une carte ;
 *  - **contenu partiel** — « 5/8 », ce qu'il reste à trouver ;
 *  - **contenu complet sans posséder le produit** — anneau ambre : tu as déjà
 *    toutes les figurines, cette boîte ne t'apporterait rien. C'est le seul cas
 *    où l'indicateur change une décision, et il ne s'allume que là.
 *
 * L'image est carrée, quand celle d'une carte est en 3/4 : une boîte n'est pas
 * une carte, et la différence de gabarit suffit à le dire. Un livre de jeu de
 * rôle (profil `books`) garde le gabarit de sa couverture, en 2/3.
 */
export default function ProductTile({
  product,
  kindLabel,
  editionLabel,
  onManage,
  onAdd,
  onRemove,
  busy = false,
  profile = "miniatures",
}: {
  product: TileProduct;
  profile?: ProductProfile;
  kindLabel: string;
  /**
   * Édition du produit, **seulement lorsqu'elle n'est pas celle en cours** :
   * une gamme qui traverse plusieurs éditions n'est pas toujours compatible
   * avec elle-même, et c'est l'exception qu'il faut signaler, pas la règle.
   */
  editionLabel?: string;
  onManage: () => void;
  onAdd?: () => void;
  onRemove?: () => void;
  busy?: boolean;
}) {
  const t = useTranslations("Collection.products");
  const locale = useLocale();

  const owned = product.quantity > 0;
  const ownership: ProductOwnership = {
    copies: product.quantity,
    owned: product.content.owned,
    total: product.content.total,
    complete: product.content.complete,
  };
  const redundant = suggestsRedundantPurchase(ownership);
  const isContainer = product.content.total > 0;
  const books = profile === "books";

  const ring = owned
    ? "ring-1 ring-emerald-500/40"
    : redundant
      ? "ring-1 ring-amber-500/50"
      : "";

  return (
    <div
      className={`group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-shadow hover:shadow-md ${ring}`}
    >
      <button
        type="button"
        onClick={onManage}
        className={`relative block w-full overflow-hidden bg-muted ${books ? "aspect-[2/3]" : "aspect-square"}`}
        aria-label={t("tile.manage", { name: product.name })}
      >
        {product.image ? (
          <Image
            src={product.image}
            alt={product.name}
            fill
            unoptimized
            sizes="(max-width: 640px) 45vw, (max-width: 1280px) 20vw, 200px"
            className={`object-cover transition-transform group-hover:scale-[1.03] ${
              owned ? "" : "opacity-60 grayscale-[35%]"
            }`}
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center">
            {isContainer ? (
              <Boxes className="size-10 text-muted-foreground" />
            ) : books ? (
              <BookOpen className="size-10 text-muted-foreground" />
            ) : (
              <Package className="size-10 text-muted-foreground" />
            )}
          </span>
        )}

        {owned ? (
          <span className="absolute right-1.5 top-1.5 rounded-full bg-emerald-500 px-2 py-0.5 text-xs font-bold text-white shadow tabular-nums">
            ×{product.quantity}
          </span>
        ) : null}

        {isContainer ? (
          <span
            className={`absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-semibold shadow tabular-nums ${
              product.content.complete
                ? "bg-emerald-500 text-white"
                : "bg-background/85 text-foreground"
            }`}
            title={
              product.content.complete
                ? redundant
                  ? t("tile.contentCompleteHint")
                  : t("tile.contentComplete")
                : t("tile.contentPartialHint")
            }
          >
            {product.content.complete ? (
              <PackageCheck className="size-3" />
            ) : (
              <PackageOpen className="size-3" />
            )}
            {product.content.owned}/{product.content.total}
          </span>
        ) : null}

        {product.tracking ? <TrackingPill tracking={product.tracking} /> : null}
      </button>

      <span className="absolute left-1.5 top-1.5 z-10 rounded-full border bg-background/85 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground shadow">
        {kindLabel}
      </span>

      {/* La variante et l'édition hors cours se rangent sous le type, l'une
          sous l'autre : un collector d'une ancienne édition porte les deux. */}
      <div className="absolute left-1.5 top-7 z-10 flex flex-col items-start gap-1">
        {product.variant ? (
          <span
            className="max-w-full truncate rounded-full border border-violet-500/40 bg-violet-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 shadow dark:text-violet-200"
            title={product.variant}
          >
            {product.variant}
          </span>
        ) : null}
        {editionLabel ? (
          <span
            className="rounded-full border border-amber-500/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 shadow dark:text-amber-200"
            title={editionLabel}
          >
            {editionLabel}
          </span>
        ) : null}
      </div>

      <div className="flex flex-1 flex-col gap-2 p-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-medium leading-tight" title={product.name}>
            {product.name}
          </p>
          <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            <span className="truncate">
              {product.setCode ? `${product.setCode} · ` : ""}
              {kindLabel}
            </span>
            {product.lang ? (
              <span className="shrink-0 rounded border px-1 font-mono text-[10px] leading-4">{product.lang}</span>
            ) : null}
          </p>
          {books ? <BookLine product={product} locale={locale} /> : null}
        </div>

        {onAdd && onRemove ? (
          <div className="mt-auto flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              className="size-7"
              disabled={!owned || busy}
              onClick={onRemove}
              aria-label={t("tile.removeOne")}
            >
              <Minus className="size-3.5" />
            </Button>
            <span className="flex-1 text-center text-sm tabular-nums">{product.quantity}</span>
            <Button
              variant="outline"
              size="icon-sm"
              className="size-7"
              disabled={busy}
              onClick={onAdd}
              aria-label={t("tile.addOne")}
            >
              <Plus className="size-3.5" />
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const PILL: Record<TrackingStatus, string> = {
  done: "bg-emerald-500 text-white",
  inProgress: "bg-amber-500 text-white",
  toPlay: "bg-background/85 text-foreground",
  abandoned: "bg-muted text-muted-foreground",
};

/** Mon statut, en bas à droite de la couverture (issue #460). */
function TrackingPill({ tracking }: { tracking: NonNullable<TileProduct["tracking"]> }) {
  const t = useTranslations("Collection.products");
  const label =
    tracking.status === "done" && !tracking.adventure
      ? t("tracking.statuses.read")
      : t(`tracking.statuses.${tracking.status}`);
  const parts =
    tracking.status === "inProgress" && tracking.partsTotal ? ` ${tracking.partsDone ?? 0}/${tracking.partsTotal}` : "";
  return (
    <span
      className={`absolute bottom-1.5 right-1.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold shadow tabular-nums ${PILL[tracking.status]}`}
    >
      {label}
      {parts}
    </span>
  );
}

/**
 * Sous le titre d'un livre : la durée annoncée par l'éditeur, et ce qu'en
 * disent les membres (avis moyen, nombre de membres qui l'ont joué ou lu).
 */
function BookLine({ product, locale }: { product: TileProduct; locale: string }) {
  const t = useTranslations("Collection.products");
  const { announced, community } = product;
  const duration = announced?.sessions
    ? t("tile.sessions", { range: formatRange(announced.sessions, locale), max: announced.sessions.max ?? announced.sessions.min })
    : announced?.hours
      ? t("tile.hours", { range: formatRange(announced.hours, locale) })
      : null;
  const players = announced?.players ? t("tile.players", { range: formatRange(announced.players, locale) }) : null;

  if (!duration && !players && !community) return null;

  return (
    <p className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-[11px] text-muted-foreground">
      {duration || players ? (
        <span className="inline-flex min-w-0 items-center gap-1">
          <Clock className="size-3 shrink-0" />
          <span className="truncate">{[duration, players].filter(Boolean).join(" · ")}</span>
        </span>
      ) : null}
      {community?.rating !== undefined ? (
        <span className="inline-flex items-center gap-0.5 tabular-nums">
          <Star className="size-3 fill-amber-400 text-amber-400" />
          {new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(community.rating)}
        </span>
      ) : null}
      {community ? (
        <span className="inline-flex items-center gap-0.5 tabular-nums" title={t("tile.members", { count: community.members })}>
          <Users className="size-3" />
          {community.members}
        </span>
      ) : null}
    </p>
  );
}
