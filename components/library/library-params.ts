import {
  LENGTH_BUCKETS,
  LIBRARY_SORTS,
  PLAYER_BUCKETS,
  type LibrarySort,
} from "@/lib/schemas/library.schema";
import { RESOURCE_KINDS, RESOURCE_LANGUAGES, type ResourceKind, type ResourceLanguage } from "@/lib/library/model";
import { readChoice } from "@/lib/navigation/url-query";

/** Les filtres de la librairie de ressources, tels que l'adresse les porte. */
export type ResourceFilters = {
  q: string;
  gameId: string;
  kind: ResourceKind | "";
  language: ResourceLanguage | "";
  players: (typeof PLAYER_BUCKETS)[number] | "";
  length: (typeof LENGTH_BUCKETS)[number] | "";
  format: "online" | "files" | "";
  sort: LibrarySort;
};

export const EMPTY_RESOURCE_FILTERS: ResourceFilters = {
  q: "",
  gameId: "",
  kind: "",
  language: "",
  players: "",
  length: "",
  format: "",
  sort: "popular",
};

export function parseResourceFilters(params: URLSearchParams): ResourceFilters {
  return {
    q: (params.get("q") ?? "").slice(0, 120),
    gameId: (params.get("gameId") ?? "").slice(0, 64),
    kind: readChoice(params, "kind", ["", ...RESOURCE_KINDS] as const, ""),
    language: readChoice(params, "language", ["", ...RESOURCE_LANGUAGES] as const, ""),
    players: readChoice(params, "players", ["", ...PLAYER_BUCKETS] as const, ""),
    length: readChoice(params, "length", ["", ...LENGTH_BUCKETS] as const, ""),
    format: readChoice(params, "format", ["", "online", "files"] as const, ""),
    sort: readChoice(params, "sort", LIBRARY_SORTS, "popular"),
  };
}

/** Seuls les filtres posés vont dans l'adresse : celle par défaut reste nue. */
export function buildResourceParams(filters: ResourceFilters): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (!value) continue;
    if (key === "sort" && value === "popular") continue;
    params.set(key, value);
  }
  return params;
}
