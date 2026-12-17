import { isIP } from "node:net";
import { sniffImageKind, type ImageKind } from "./image-upload";

/**
 * Une image donnée par un assistant (outil MCP) plutôt que par un formulaire :
 * soit l'adresse d'une image en ligne, que le serveur télécharge, soit son
 * contenu en base64.
 *
 * Les mêmes règles que `readImageUpload` : formats permis, poids maximal, et
 * le format se lit dans les premiers octets, jamais dans ce qu'annonce la
 * source (en-tête `Content-Type`, extension, préfixe `data:`).
 *
 * Le téléchargement part du serveur : il ne doit pas servir à lire une adresse
 * interne. D'où HTTPS seulement, aucun nom ni adresse de réseau privé, des
 * redirections suivies à la main et revérifiées à chaque saut, un délai, et un
 * poids compté au fil de la lecture plutôt que cru sur `Content-Length`.
 */

export type ImageSource = { url?: string; data?: string };

export type RemoteImage = { bytes: Uint8Array; kind: ImageKind; contentType: string } | { error: string };

const CONTENT_TYPES: Record<ImageKind, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

export const IMAGE_EXTENSIONS: Record<ImageKind, string> = { jpeg: "jpg", png: "png", webp: "webp", gif: "gif" };

const MEGABYTE = 1024 * 1024;
const MAX_REDIRECTS = 3;
const TIMEOUT_MS = 15_000;

/** Vrai si l'hôte désigne la machine elle-même ou un réseau privé. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  const version = isIP(host);
  if (version === 4) {
    const [a, b] = host.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  if (version === 6) {
    if (host === "::" || host === "::1") return true;
    // IPv4 glissée dans une IPv6 (::ffff:10.0.0.1).
    const mapped = host.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateHost(mapped[1]);
    return /^(fc|fd|fe8|fe9|fea|feb)/.test(host);
  }
  return false;
}

/** L'adresse si on accepte de la télécharger, sinon le message d'erreur. */
export function checkImageUrl(raw: string): { url: URL } | { error: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { error: "Adresse d'image invalide." };
  }
  if (url.protocol !== "https:") return { error: "L'adresse de l'image doit commencer par https://." };
  if (url.username || url.password) return { error: "L'adresse de l'image ne doit pas contenir d'identifiants." };
  if (url.port && url.port !== "443") return { error: "L'adresse de l'image ne doit pas préciser de port." };
  if (isPrivateHost(url.hostname)) return { error: "Cette adresse désigne un réseau privé : elle est refusée." };
  return { url };
}

function describeKinds(kinds: ImageKind[]): string {
  const names = kinds.map((kind) => ({ jpeg: "JPG", png: "PNG", webp: "WebP", gif: "GIF" })[kind]);
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} ou ${names[names.length - 1]}` : names[0];
}

/** Vérifie le format et le poids d'une image déjà lue. */
export function checkImageBytes(bytes: Uint8Array, options: { kinds: ImageKind[]; maxMegabytes: number }): RemoteImage {
  if (bytes.length === 0) return { error: "L'image est vide." };
  if (bytes.length > options.maxMegabytes * MEGABYTE) {
    return { error: `L'image est trop volumineuse (max ${options.maxMegabytes} Mo).` };
  }
  const kind = sniffImageKind(bytes.subarray(0, 12));
  if (!kind || !options.kinds.includes(kind)) {
    return { error: `Ce n'est pas une image permise. Utilisez ${describeKinds(options.kinds)}.` };
  }
  return { bytes, kind, contentType: CONTENT_TYPES[kind] };
}

/** Décode un contenu base64, avec ou sans préfixe `data:image/…;base64,`. */
export function decodeImageData(data: string): Uint8Array | null {
  const payload = data.trim().replace(/^data:[^,]*;base64,/i, "").replace(/\s+/g, "");
  if (payload.length === 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(payload)) return null;
  return new Uint8Array(Buffer.from(payload, "base64"));
}

async function readCapped(response: Response, maxBytes: number): Promise<Uint8Array | null> {
  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** Télécharge une image, en revérifiant chaque redirection. */
export async function fetchRemoteImage(
  raw: string,
  options: { kinds: ImageKind[]; maxMegabytes: number; fetchImpl?: typeof fetch },
): Promise<RemoteImage> {
  const doFetch = options.fetchImpl ?? fetch;
  let target = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const checked = checkImageUrl(target);
    if ("error" in checked) return checked;

    let response: Response;
    try {
      response = await doFetch(checked.url, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { accept: "image/*" },
      });
    } catch {
      return { error: "L'image n'a pas pu être téléchargée (adresse injoignable ou trop lente)." };
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) return { error: "L'adresse de l'image redirige sans dire où." };
      target = new URL(location, checked.url).toString();
      continue;
    }
    if (!response.ok) return { error: `L'image n'a pas pu être téléchargée (réponse ${response.status}).` };

    const bytes = await readCapped(response, options.maxMegabytes * MEGABYTE);
    if (!bytes) return { error: `L'image est trop volumineuse (max ${options.maxMegabytes} Mo).` };
    return checkImageBytes(bytes, options);
  }
  return { error: "L'adresse de l'image redirige trop de fois." };
}

/** Lit l'image d'une source : adresse à télécharger ou contenu base64, l'un ou l'autre. */
export async function readImageSource(
  source: ImageSource,
  options: { kinds: ImageKind[]; maxMegabytes: number; fetchImpl?: typeof fetch },
): Promise<RemoteImage> {
  const hasUrl = Boolean(source.url?.trim());
  const hasData = Boolean(source.data?.trim());
  if (hasUrl === hasData) return { error: "Donnez soit l'adresse de l'image (url), soit son contenu en base64 (data)." };
  if (hasUrl) return fetchRemoteImage(source.url!.trim(), options);
  const bytes = decodeImageData(source.data!);
  if (!bytes) return { error: "Le contenu base64 de l'image est illisible." };
  return checkImageBytes(bytes, options);
}
