"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { DateTime } from "luxon";
import { useLocale, useTranslations } from "next-intl";
import { Loader2, Pencil, Star, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Stars } from "@/components/products/ProductAbout";
import { Link } from "@/i18n/navigation";
import type { LibraryReview } from "@/lib/db/library-resources";
import { LIBRARY_REVIEW_TAGS, averageRating, type LibraryReviewTag, type ResourceStats } from "@/lib/library/model";
import { cn } from "@/lib/utils";
import RichText from "@/components/rich-text/RichText";
import RichTextEditor from "@/components/rich-text/RichTextEditor";

type Role = "gm" | "player" | "reader";

/**
 * Notes et avis (une par membre) : la moyenne et les étiquettes qui
 * ressortent en tête, mon avis à part, puis ceux des autres.
 */
export function ReviewsSection({
  resourceId,
  stats,
  initial,
  myReview: initialMine,
  playable,
  signedIn,
  isAuthor,
  moderator,
  shareKey,
}: {
  /** Clé du lien de partage, pour une ressource « par lien ». */
  shareKey?: string;
  resourceId: string;
  stats: ResourceStats;
  initial: { reviews: LibraryReview[]; total: number };
  myReview: LibraryReview | null;
  playable: boolean;
  signedIn: boolean;
  isAuthor: boolean;
  moderator: boolean;
}) {
  const t = useTranslations("Library");
  const locale = useLocale();
  const keyParam = shareKey ? `k=${shareKey}` : "";
  const router = useRouter();
  const [mine, setMine] = useState(initialMine);
  const [reviews, setReviews] = useState(initial.reviews);
  const [total, setTotal] = useState(initial.total);
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  const average = averageRating(stats);
  const topTags = Object.entries(stats.tagCounts ?? {})
    .filter(([, count]) => (count ?? 0) > 0)
    .sort((a, b) => (b[1] ?? 0) - (a[1] ?? 0))
    .slice(0, 4) as [LibraryReviewTag, number][];

  const others = reviews.filter((review) => review.id !== mine?.id);

  const save = async (input: { rating: number; tags: LibraryReviewTag[]; text?: string; role?: Role }) => {
    setBusy(true);
    try {
      const response = await fetch(`/api/library/resources/${resourceId}/reviews${keyParam ? `?${keyParam}` : ""}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : t("reviews.error"));
      setMine(data as LibraryReview);
      setEditing(false);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("reviews.error"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (reviewId?: string) => {
    setBusy(true);
    const query = reviewId ? `?reviewId=${encodeURIComponent(reviewId)}` : "";
    const response = await fetch(`/api/library/resources/${resourceId}/reviews${query}`, { method: "DELETE" }).catch(
      () => null
    );
    setBusy(false);
    if (!response?.ok) {
      toast.error(t("reviews.error"));
      return;
    }
    if (reviewId) {
      setReviews((current) => current.filter((review) => review.id !== reviewId));
      setTotal((current) => Math.max(0, current - 1));
    } else {
      setMine(null);
    }
    router.refresh();
  };

  const more = async () => {
    const next = page + 1;
    const response = await fetch(`/api/library/resources/${resourceId}/reviews?page=${next}${keyParam ? `&${keyParam}` : ""}`).catch(() => null);
    if (!response?.ok) return;
    const data: { reviews: LibraryReview[]; total: number } = await response.json();
    setReviews((current) => [...current, ...data.reviews]);
    setTotal(data.total);
    setPage(next);
  };

  return (
    <section id="avis" className="flex flex-col gap-4 rounded-xl border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">{t("reviews.title")}</h2>
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {average !== undefined ? (
            <>
              <Stars value={average} className="size-4" />
              <span className="font-semibold">{t("reviews.average", { rating: average.toFixed(1) })}</span>
            </>
          ) : null}
          <span className="text-muted-foreground">{t("reviews.count", { count: stats.reviewCount })}</span>
        </div>
      </div>

      {topTags.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {topTags.map(([tag, count]) => (
            <span key={tag} className="rounded-full border bg-muted px-2.5 py-0.5 text-xs">
              {t(`reviewTags.${tag}`)} · {count}
            </span>
          ))}
        </div>
      ) : null}

      {!signedIn ? (
        <p className="text-sm text-muted-foreground">
          <Link href="/login" className="underline">
            {t("reviews.signIn")}
          </Link>
        </p>
      ) : isAuthor ? (
        <p className="text-sm text-muted-foreground">{t("reviews.ownResource")}</p>
      ) : editing || !mine ? (
        editing ? (
          <ReviewForm
            initial={mine}
            playable={playable}
            busy={busy}
            onCancel={() => setEditing(false)}
            onSubmit={save}
          />
        ) : (
          <div>
            <Button type="button" variant="outline" onClick={() => setEditing(true)}>
              <Star />
              {t("reviews.write")}
            </Button>
          </div>
        )
      ) : (
        <div className="rounded-lg border border-primary/40 bg-primary/5 p-3">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-primary">{t("reviews.mine")}</span>
            <div className="flex flex-wrap gap-1">
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => setEditing(true)}>
                <Pencil />
                {t("reviews.editMine")}
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => void remove()}>
                <Trash2 />
                {t("reviews.deleteMine")}
              </Button>
            </div>
          </div>
          <ReviewItem review={mine} locale={locale} />
        </div>
      )}

      {others.length === 0 && !mine ? (
        <p className="text-sm text-muted-foreground">{t("reviews.empty")}</p>
      ) : (
        <ul className="flex flex-col divide-y">
          {others.map((review) => (
            <li key={review.id} className="py-3">
              <ReviewItem review={review} locale={locale} />
              {moderator ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mt-1"
                  disabled={busy}
                  onClick={() => void remove(review.id)}
                >
                  <Trash2 />
                  {t("reviews.remove")}
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      {reviews.length < total ? (
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => void more()}>
            {t("reviews.more")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}

function ReviewItem({ review, locale }: { review: LibraryReview; locale: string }) {
  const t = useTranslations("Library");
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <Link href={review.author.path} className="font-medium hover:underline">
          {review.author.name}
        </Link>
        <Stars value={review.rating} className="size-3.5" />
        {review.role ? (
          <span className="rounded-full border px-1.5 text-[10px] leading-4 text-muted-foreground">
            {t(`reviews.roleBadge.${review.role}`)}
          </span>
        ) : null}
        <span className="text-xs text-muted-foreground">
          {DateTime.fromISO(review.updatedAt).setLocale(locale).toLocaleString(DateTime.DATE_MED)}
        </span>
      </div>
      {review.tags.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {review.tags.map((tag) => (
            <span key={tag} className="rounded-full border px-1.5 text-[10px] leading-4">
              {t(`reviewTags.${tag}`)}
            </span>
          ))}
        </div>
      ) : null}
      {review.text ? <RichText markdown={review.text} inheritColor className="prose-p:my-1" /> : null}
    </div>
  );
}

function ReviewForm({
  initial,
  playable,
  busy,
  onCancel,
  onSubmit,
}: {
  initial: LibraryReview | null;
  playable: boolean;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (input: { rating: number; tags: LibraryReviewTag[]; text?: string; role?: Role }) => void;
}) {
  const t = useTranslations("Library");
  const [rating, setRating] = useState(initial?.rating ?? 0);
  const [tags, setTags] = useState<LibraryReviewTag[]>(initial?.tags ?? []);
  const [text, setText] = useState(initial?.text ?? "");
  const [role, setRole] = useState<Role | undefined>(initial?.role);
  const roles: Role[] = playable ? ["gm", "player", "reader"] : ["reader"];

  return (
    <form
      className="flex flex-col gap-3 rounded-lg border p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (rating < 1) return;
        onSubmit({ rating, tags, ...(text.trim() ? { text: text.trim() } : {}), ...(role ? { role } : {}) });
      }}
    >
      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium">{t("reviews.rating")}</span>
        <div className="flex gap-1" role="radiogroup" aria-label={t("reviews.rating")}>
          {[1, 2, 3, 4, 5].map((value) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={rating === value}
              aria-label={String(value)}
              onClick={() => setRating(value)}
              className="rounded p-0.5"
            >
              <Star
                className={cn(
                  "size-6",
                  value <= rating ? "fill-amber-400 text-amber-400" : "text-muted-foreground/40"
                )}
              />
            </button>
          ))}
        </div>
      </div>

      {playable ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium">{t("reviews.role")}</span>
          <div className="flex flex-wrap gap-1">
            {roles.map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={role === value}
                onClick={() => setRole(role === value ? undefined : value)}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs",
                  role === value ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"
                )}
              >
                {t(`reviews.roles.${value}`)}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-1">
        <span className="text-xs font-medium">{t("reviews.tags")}</span>
        <div className="flex flex-wrap gap-1">
          {LIBRARY_REVIEW_TAGS.map((tag) => {
            const active = tags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                aria-pressed={active}
                onClick={() => setTags(active ? tags.filter((entry) => entry !== tag) : [...tags, tag])}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-xs",
                  active ? "border-primary bg-primary/10 text-primary" : "text-muted-foreground"
                )}
              >
                {t(`reviewTags.${tag}`)}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="review-text" className="text-xs font-medium">
          {t("reviews.text")}
        </label>
        <RichTextEditor
          id="review-text"
          variant="compact"
          value={text}
          maxLength={2000}
          rows={3}
          placeholder={t("reviews.textPlaceholder")}
          onChange={setText}
        />
      </div>

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={busy}>
          {t("reviews.cancel")}
        </Button>
        <Button type="submit" disabled={busy || rating < 1}>
          {busy ? <Loader2 className="animate-spin" /> : null}
          {t("reviews.submit")}
        </Button>
      </div>
    </form>
  );
}
