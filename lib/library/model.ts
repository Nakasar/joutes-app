/**
 * La librairie de ressources partagées : scénarios maison, aides de jeu,
 * guides, règles maison, plans, prétirés, modèles de fiche, missions.
 *
 * Ce module ne parle ni à la base ni au réseau : il tient le vocabulaire, les
 * plafonds et les règles qui se testent seules (qui voit quoi, combien
 * d'espace reste, quel fichier est accepté). La base vit dans
 * `lib/db/library-*.ts`, les écrans dans `app/[locale]/(app)/library`.
 */

export const RESOURCE_KINDS = [
  "scenario",
  "aid",
  "guide",
  "houseRules",
  "maps",
  "pregens",
  "sheetTemplate",
  "mission",
] as const;
export type ResourceKind = (typeof RESOURCE_KINDS)[number];

/** Les types qui décrivent une partie à jouer : joueurs, séances, heures, suivi. */
export const PLAYABLE_KINDS: readonly ResourceKind[] = ["scenario", "mission"];

export function isPlayableKind(kind: ResourceKind): boolean {
  return PLAYABLE_KINDS.includes(kind);
}

/**
 * - `public` : listée dans la librairie et sur les fiches produit.
 * - `unlisted` : lisible par qui a le lien, jamais listée.
 * - `group` : réservée aux membres d'un groupe de jeu.
 * - `private` : l'auteur seul — c'est aussi le brouillon.
 */
export const RESOURCE_VISIBILITIES = ["public", "unlisted", "group", "private"] as const;
export type ResourceVisibility = (typeof RESOURCE_VISIBILITIES)[number];

/**
 * - `published` : visible selon sa visibilité.
 * - `pending` : un fichier attend la relecture d'un modérateur (compte sans
 *   Réputation) ; seuls l'auteur et les modérateurs la voient.
 * - `rejected` : refusée en relecture ; l'auteur la voit avec le motif.
 */
export const RESOURCE_STATUSES = ["published", "pending", "rejected"] as const;
export type ResourceStatus = (typeof RESOURCE_STATUSES)[number];

export const RESOURCE_LICENSES = ["cc-by", "cc-by-sa", "cc-by-nc", "cc-by-nc-sa", "cc0", "all-rights-reserved"] as const;
export type ResourceLicense = (typeof RESOURCE_LICENSES)[number];

export const RESOURCE_LANGUAGES = ["fr", "en", "de", "it", "es"] as const;
export type ResourceLanguage = (typeof RESOURCE_LANGUAGES)[number];

/** Les étiquettes d'un avis : fixes, pour qu'elles se comptent et se traduisent. */
export const LIBRARY_REVIEW_TAGS = [
  "readyToPlay",
  "clear",
  "beautiful",
  "atmosphere",
  "beginners",
  "replay",
  "tooLong",
  "needsWork",
] as const;
export type LibraryReviewTag = (typeof LIBRARY_REVIEW_TAGS)[number];

export const FILE_KINDS = ["pdf", "image", "zip"] as const;
export type FileKind = (typeof FILE_KINDS)[number];

export const FILE_CONTENT_TYPES: Record<FileKind, string[]> = {
  pdf: ["application/pdf"],
  image: ["image/jpeg", "image/png", "image/webp"],
  zip: ["application/zip", "application/x-zip-compressed"],
};

export const ALLOWED_CONTENT_TYPES = Object.values(FILE_CONTENT_TYPES).flat();

const MEGABYTE = 1024 * 1024;

/** Un fichier : au-delà, c'est un livre entier, pas une aide de jeu. */
export const MAX_FILE_BYTES = 20 * MEGABYTE;
/** Décision de Kevin (2026-12-12) : 50 Mo sans abonnement, 1 Go avec Pro ou Expert. */
export const FREE_QUOTA_BYTES = 50 * MEGABYTE;
export const SUBSCRIBER_QUOTA_BYTES = 1024 * MEGABYTE;
export const MAX_FILES_PER_RESOURCE = 20;
export const MAX_LINKS_PER_RESOURCE = 10;
export const MAX_VERSIONS_KEPT = 30;
export const MAX_COLLECTION_ITEMS = 100;
export const MAX_COLLECTIONS_PER_USER = 50;
export const MAX_RESOURCES_PER_USER = 500;

/** Le dossier du magasin de blobs où vivent les fichiers d'un compte. */
export function blobFolderFor(userId: string): string {
  return `library/${userId}/`;
}

/** L'espace d'un compte selon ses plans d'abonnement. */
export function quotaFor(plans: readonly string[]): number {
  return plans.includes("pro") || plans.includes("expert") ? SUBSCRIBER_QUOTA_BYTES : FREE_QUOTA_BYTES;
}

/** Ce qu'un nouveau fichier peut peser : le plafond par fichier, et ce qui reste. */
export function allowedUploadBytes(usedBytes: number, quotaBytes: number): number {
  return Math.max(0, Math.min(MAX_FILE_BYTES, quotaBytes - usedBytes));
}

/**
 * Le format que disent les premiers octets, ou `null`.
 *
 * Le type annoncé par le navigateur ne suffit pas : un envoi fabriqué à la
 * main annonce `application/pdf` sur n'importe quoi, que le stockage
 * resservirait sous notre nom.
 */
export function sniffFileKind(bytes: Uint8Array): FileKind | null {
  const startsWith = (signature: number[], offset = 0) =>
    bytes.length >= offset + signature.length && signature.every((byte, index) => bytes[offset + index] === byte);

  if (startsWith([0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf"; // %PDF-
  if (startsWith([0x50, 0x4b, 0x03, 0x04]) || startsWith([0x50, 0x4b, 0x05, 0x06])) return "zip";
  if (startsWith([0xff, 0xd8, 0xff])) return "image";
  if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image";
  if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) return "image";
  return null;
}

/** Le format d'après le type annoncé, ou `null` s'il n'est pas accepté. */
export function fileKindOf(contentType: string): FileKind | null {
  const type = contentType.split(";")[0]!.trim().toLowerCase();
  for (const kind of FILE_KINDS) {
    if (FILE_CONTENT_TYPES[kind].includes(type)) return kind;
  }
  return null;
}

export type ResourceFile = {
  id: string;
  name: string;
  /** Adresse du blob : montrée à l'auteur seulement ; les autres passent par la route de téléchargement. */
  url?: string;
  pathname?: string;
  size: number;
  contentType: string;
  kind: FileKind;
  /** Libellé facultatif : « Plans pour table virtuelle ». */
  label?: string;
  /** Réservé au meneur : masqué tant que le lecteur ne l'a pas demandé. */
  gmOnly?: boolean;
  /** La version à laquelle le fichier a été ajouté. */
  addedIn?: string;
  uploadedAt: string;
};

export type ResourceLink = { url: string; label: string };

/** Un membre tel qu'une liste l'affiche : nom ou tag, avatar, adresse du profil. */
export type AuthorRef = { id: string; name: string; tag?: string; avatar?: string; path: string };

export type ResourceVersion = { number: string; notes?: string; at: string };

export type PlayInfo = {
  playersMin?: number;
  playersMax?: number;
  sessionsMin?: number;
  sessionsMax?: number;
  hoursMin?: number;
  hoursMax?: number;
  era?: string;
  level?: string;
  themes?: string[];
};

export type ResourceStats = {
  favorites: number;
  downloads: number;
  views: number;
  reviewCount: number;
  ratingSum: number;
  /** Clé du tri « Mieux notées » (moyenne lissée), calculée à chaque avis. */
  score?: number;
  tagCounts: Partial<Record<LibraryReviewTag, number>>;
};

export type LibraryResource = {
  id: string;
  authorId: string;
  author?: AuthorRef;
  kind: ResourceKind;
  title: string;
  summary?: string;
  /** Markdown ; les blocs `:::meneur` sont masqués au lecteur jusqu'à ce qu'il les demande. */
  body?: string;
  gameId?: string;
  game?: { id: string; name: string; slug?: string };
  /** Les produits du catalogue que la ressource accompagne. */
  productIds: string[];
  /** Les titres (`work`) correspondants : VF et VO d'un produit partagent les ressources. */
  works: string[];
  language: ResourceLanguage;
  visibility: ResourceVisibility;
  playGroupId?: string;
  playGroup?: { id: string; name: string };
  status: ResourceStatus;
  statusReason?: string;
  license: ResourceLicense;
  play?: PlayInfo;
  tags: string[];
  coverUrl?: string;
  files: ResourceFile[];
  links: ResourceLink[];
  version: string;
  versions: ResourceVersion[];
  stats: ResourceStats;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
  /** Vrai si la ressource a un texte : les listes ne transportent pas le texte lui-même. */
  hasBody?: boolean;
  /**
   * La clé du lien de partage d'une ressource « par lien » (`?k=`). Montrée à
   * l'auteur seulement : l'identifiant seul se devine, pas cette clé.
   */
  shareKey?: string;
};

export type ResourceViewer = {
  userId?: string;
  /** Groupes de jeu dont la personne est membre. */
  playGroupIds?: string[];
  /** Modérateur de la librairie (administrateur). */
  moderator?: boolean;
  /** La clé `?k=` du lien de partage, si la personne est arrivée par lui. */
  shareKey?: string;
};

/** Qui peut lire une ressource (le lien direct compris). */
export function canReadResource(
  resource: Pick<LibraryResource, "authorId" | "visibility" | "playGroupId" | "status" | "shareKey">,
  viewer: ResourceViewer,
  options: { unlocked?: boolean } = {},
): boolean {
  if (viewer.moderator) return true;
  if (viewer.userId && viewer.userId === resource.authorId) return true;
  if (resource.status !== "published") return false;
  switch (resource.visibility) {
    case "public":
      return true;
    case "unlisted":
      // Le lien porte une clé aléatoire : l'identifiant seul ne suffit pas.
      // `unlocked` : la personne l'a déjà eue (favori), ou l'auteur l'a mise dans sa collection.
      return Boolean(options.unlocked || (resource.shareKey && viewer.shareKey === resource.shareKey));
    case "group":
      return Boolean(resource.playGroupId && viewer.playGroupIds?.includes(resource.playGroupId));
    default:
      return false;
  }
}

/**
 * Le statut d'une ressource après une modification.
 *
 * Un compte sans Réputation (rang Page) qui montre à d'autres un PDF ou une
 * archive que personne n'a relu attend un modérateur : c'est là que se glisse
 * un livre du commerce scanné. « Pas relu » se juge sur la date d'ajout du
 * fichier, comparée à la dernière relecture : un PDF ajouté pendant que la
 * ressource était privée n'y échappe pas au moment où elle devient publique.
 * Une ressource refusée ne repasse pas d'elle-même : l'auteur doit la modifier.
 */
export function nextResourceStatus(
  resource: {
    visibility: ResourceVisibility;
    status: ResourceStatus;
    files: { kind: FileKind; uploadedAt: Date }[];
    filesReviewedAt?: Date;
  },
  context: { lowReputation: boolean; edited: boolean },
): ResourceStatus {
  const keepRejected = resource.status === "rejected" && !context.edited;
  const reviewedAt = resource.filesReviewedAt;
  const unreviewed = resource.files.some(
    (file) => (file.kind === "pdf" || file.kind === "zip") && (!reviewedAt || file.uploadedAt > reviewedAt),
  );
  if (!unreviewed || resource.visibility === "private" || !context.lowReputation) return keepRejected ? "rejected" : "published";
  return keepRejected ? "rejected" : "pending";
}

/** Un PDF ou un ZIP jamais relu : la réputation de l'auteur n'est lue que dans ce cas. */
export function hasUnreviewedRiskyFile(resource: { files: { kind: FileKind; uploadedAt: Date }[]; filesReviewedAt?: Date }): boolean {
  return resource.files.some(
    (file) =>
      (file.kind === "pdf" || file.kind === "zip") && (!resource.filesReviewedAt || file.uploadedAt > resource.filesReviewedAt),
  );
}

/** Ce qui s'affiche dans une liste (librairie, fiche produit, profil). */
export function isListed(resource: Pick<LibraryResource, "visibility" | "status">): boolean {
  return resource.visibility === "public" && resource.status === "published";
}

export function averageRating(stats: Pick<ResourceStats, "reviewCount" | "ratingSum">): number | undefined {
  if (stats.reviewCount <= 0) return undefined;
  return Math.round((stats.ratingSum / stats.reviewCount) * 10) / 10;
}

/**
 * Le numéro de version qui suit : « 1.3 » → « 1.4 », « 2 » → « 2.1 ».
 * L'auteur peut toujours en choisir un autre.
 */
export function nextVersionNumber(current: string): string {
  const match = /^(\d+)(?:\.(\d+))?$/.exec(current.trim());
  if (!match) return "1.0";
  const major = Number(match[1]);
  const minor = match[2] === undefined ? 0 : Number(match[2]);
  return `${major}.${minor + 1}`;
}

export const GM_BLOCK_OPEN = ":::meneur";

export type BodySegment = { gm: boolean; text: string };

/**
 * Le corps découpé en passages ordinaires et en passages réservés au meneur.
 *
 * Un passage réservé s'ouvre par une ligne `:::meneur` et se ferme par une
 * ligne `:::`. Un bloc jamais fermé court jusqu'à la fin : mieux vaut cacher
 * trop qu'éventer un dénouement.
 */
export function splitGmBlocks(body: string): BodySegment[] {
  const segments: BodySegment[] = [];
  let current: string[] = [];
  let gm = false;

  const flush = () => {
    const text = current.join("\n").trim();
    if (text) segments.push({ gm, text });
    current = [];
  };

  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!gm && /^:::\s*(meneur|mj|gm)\s*$/i.test(trimmed)) {
      flush();
      gm = true;
      continue;
    }
    if (gm && trimmed === ":::") {
      flush();
      gm = false;
      continue;
    }
    current.push(line);
  }
  flush();
  return segments;
}

/** Le corps sans ses passages réservés : ce qu'on peut citer ou indexer. */
export function publicBody(body: string): string {
  return splitGmBlocks(body)
    .filter((segment) => !segment.gm)
    .map((segment) => segment.text)
    .join("\n\n");
}

/** « 4,2 Mo », « 830 Ko ». */
export function formatBytes(bytes: number, locale = "fr"): string {
  const units = locale.startsWith("fr") ? ["o", "Ko", "Mo", "Go"] : ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  const digits = unit >= 2 && value < 10 ? 1 : 0;
  return `${value.toLocaleString(locale, { maximumFractionDigits: digits })} ${units[unit]}`;
}

/** Un nom de fichier sûr pour un chemin de blob : ni dossier, ni caractère exotique. */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "fichier";
  const cleaned = base
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+/, "")
    .slice(0, 120);
  return cleaned || "fichier";
}

export type CollectionItem =
  | { type: "resource"; id: string; note?: string }
  | { type: "product"; id: string; gameId: string; note?: string };

export const COLLECTION_VISIBILITIES = ["public", "unlisted", "private"] as const;
export type CollectionVisibility = (typeof COLLECTION_VISIBILITIES)[number];

export type LibraryCollection = {
  id: string;
  ownerId: string;
  owner?: AuthorRef;
  title: string;
  description?: string;
  gameId?: string;
  visibility: CollectionVisibility;
  /** Les entrées brutes : au propriétaire seulement (les autres lisent `entries`, filtrées). */
  items: CollectionItem[];
  /** Le nombre d'entrées, pour les listes. */
  itemCount: number;
  followers: number;
  createdAt: string;
  updatedAt: string;
  /** Clé du lien de partage d'une collection « par lien », montrée au propriétaire seulement. */
  shareKey?: string;
};

export function canReadCollection(
  collection: Pick<LibraryCollection, "ownerId" | "visibility" | "shareKey">,
  viewer: ResourceViewer,
  options: { unlocked?: boolean } = {},
): boolean {
  if (viewer.moderator) return true;
  if (viewer.userId && viewer.userId === collection.ownerId) return true;
  if (collection.visibility === "public") return true;
  if (collection.visibility === "unlisted") {
    return Boolean(options.unlocked || (collection.shareKey && viewer.shareKey === collection.shareKey));
  }
  return false;
}

/** Une clé de lien de partage : 128 bits aléatoires, lisibles dans une adresse. */
export function newShareKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** L'adresse d'une page de la librairie, avec la clé de partage s'il y en a une. */
export function withShareKey(path: string, shareKey?: string): string {
  return shareKey ? `${path}${path.includes("?") ? "&" : "?"}k=${shareKey}` : path;
}

/** La clé du suivi d'un scénario maison, à côté des titres du commerce. */
export function libraryTrackingKey(resourceId: string): string {
  return `library:${resourceId}`;
}
