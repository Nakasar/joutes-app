/**
 * Les articles du profil (`userContents`, genre `article`) deviennent des
 * Guides de la librairie (décision du 2026-12-12) : même texte, même
 * visibilité, même jeu. Les vidéos et les replays restent sur le profil.
 *
 * Module pur, partagé par le script de migration et ses tests.
 */

import { ObjectId } from "mongodb";

import { isAppBlobImageUrl } from "../media/blob-image-url.ts";
import { newShareKey } from "./model.ts";

export type LegacyArticle = {
  _id: ObjectId;
  authorId: string;
  kind: string;
  visibility: "public" | "private";
  title: string;
  summary?: string;
  body?: string;
  gameId?: string;
  thumbnail?: string;
  publishedAt: string;
  updatedAt?: string;
};

const hexId = /^[0-9a-f]{24}$/i;

function dateOf(value: string | undefined, fallback: Date): Date {
  const date = value ? new Date(value) : null;
  return date && !Number.isNaN(date.getTime()) ? date : fallback;
}

/** Le document `library-resources` d'un article, ou `null` s'il ne peut pas l'être (auteur illisible). */
export function articleToResource(article: LegacyArticle, now: Date) {
  if (!hexId.test(article.authorId)) return null;
  const publishedAt = dateOf(article.publishedAt, now);
  const updatedAt = dateOf(article.updatedAt, publishedAt);
  return {
    _id: new ObjectId(),
    authorId: new ObjectId(article.authorId),
    kind: "guide" as const,
    title: article.title.slice(0, 140),
    ...(article.summary ? { summary: article.summary.slice(0, 600) } : {}),
    ...(article.body ? { body: article.body.slice(0, 60_000) } : {}),
    hasBody: Boolean(article.body),
    ...(article.gameId && hexId.test(article.gameId) ? { gameId: new ObjectId(article.gameId) } : {}),
    // La vignette suit si elle vient de notre stockage (la seule couverture que la librairie affiche).
    ...(article.thumbnail && isAppBlobImageUrl(article.thumbnail) ? { coverUrl: article.thumbnail } : {}),
    productIds: [] as string[],
    works: [] as string[],
    language: "fr" as const,
    visibility: article.visibility === "public" ? ("public" as const) : ("private" as const),
    status: "published" as const,
    shareKey: newShareKey(),
    // L'auteur n'a jamais choisi de licence ouverte : on ne lui en prête pas.
    license: "all-rights-reserved" as const,
    // Un article public avait été publié par son auteur, sur son profil.
    ...(article.visibility === "public" ? { rightsAttestedAt: publishedAt } : {}),
    tags: [] as string[],
    files: [],
    links: [],
    version: "1.0",
    versions: [{ number: "1.0", at: publishedAt }],
    stats: { favorites: 0, downloads: 0, views: 0, reviewCount: 0, ratingSum: 0, tagCounts: {} },
    createdAt: publishedAt,
    updatedAt,
    publishedAt,
    legacyContentId: article._id,
  };
}
