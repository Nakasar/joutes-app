import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { collectionBrowseKey, readCollectionBrowseState } from "@/lib/collection/browse-state";

/**
 * La clé de l'écran de collection : elle change quand l'adresse demande une
 * autre recherche, pour que Next ne rouvre pas l'écran d'une visite précédente
 * (qui effaçait alors le filtre de l'adresse).
 *
 * Exécution : `npm run test`.
 */

const key = (query: string) => collectionBrowseKey(readCollectionBrowseState(new URLSearchParams(query)));

describe("clé de l'écran de collection", () => {
  it("diffère entre la collection entière et une extension", () => {
    assert.notEqual(key(""), key("setCode=OGN"));
    assert.notEqual(key("setCode=OGN"), key("setCode=SFD"));
  });

  it("est la même pour le lien de la page Extensions et l'adresse réécrite", () => {
    // L'écran réécrit `?setCode=OGN` en `?search=set:OGN` : revenir sur cette
    // adresse ne doit pas repartir de zéro.
    assert.equal(key("setCode=OGN"), key("search=set%3AOGN"));
  });

  it("ne tient pas compte de « Toutes les extensions »", () => {
    assert.equal(key("setCode=all"), key(""));
  });

  it("suit la page, les filtres et la possession", () => {
    assert.notEqual(key("search=set%3AOGN"), key("search=set%3AOGN&page=2"));
    assert.notEqual(key(""), key("owned=owned"));
    assert.notEqual(key(""), key("in_domain=Fury"));
  });
});
