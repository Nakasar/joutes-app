import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  type NavGame,
  gameToolLinks,
  menuToolLinks,
  selectMenuGames,
  shortcutToolLinks,
  showsGameTools,
} from "./nav-menu";

/**
 * Tests du menu « Jeux » de la barre de navigation. Ce qui compte ici, c'est
 * l'ordre des sources — un choix explicite passe avant un choix vague, qui
 * passe avant un défaut — et le fait qu'un menu ne soit jamais vide.
 *
 * Exécution : `npm run test`.
 */

const shatterpoint: NavGame = {
  id: "aaaaaaaaaaaaaaaaaaaaaaa1",
  name: "Star Wars: Shatterpoint",
  slug: "shatterpoint",
  features: { products: true, battleReports: true, rules: true },
};
const magic: NavGame = {
  id: "aaaaaaaaaaaaaaaaaaaaaaa2",
  name: "Magic: The Gathering",
  slug: "mtg",
  features: { cards: true, collection: true, deckChecker: true, decks: true },
};
const defaults: NavGame[] = [
  { id: "d1", name: "Riftbound", slug: "riftbound" },
  { id: "d2", name: "Magic: The Gathering", slug: "mtg" },
];

describe("selectMenuGames", () => {
  it("préfère les favoris aux jeux suivis", () => {
    const selection = selectMenuGames({
      followed: [shatterpoint, magic],
      favoriteIds: [magic.id],
      defaults,
    });

    assert.equal(selection.source, "favorites");
    assert.deepEqual(selection.games.map((game) => game.id), [magic.id]);
  });

  it("garde l'ordre des jeux suivis, pas celui des favoris", () => {
    const selection = selectMenuGames({
      followed: [shatterpoint, magic],
      favoriteIds: [magic.id, shatterpoint.id],
      defaults,
    });

    assert.deepEqual(selection.games.map((game) => game.id), [shatterpoint.id, magic.id]);
  });

  it("ignore un favori qui n'est plus suivi", () => {
    const selection = selectMenuGames({
      followed: [shatterpoint],
      favoriteIds: ["un-jeu-oublié"],
      defaults,
    });

    assert.equal(selection.source, "followed");
    assert.deepEqual(selection.games.map((game) => game.id), [shatterpoint.id]);
  });

  it("retombe sur les jeux par défaut sans favori ni jeu suivi", () => {
    const selection = selectMenuGames({ followed: [], favoriteIds: [], defaults });

    assert.equal(selection.source, "defaults");
    assert.deepEqual(selection.games, defaults);
  });
});

describe("showsGameTools", () => {
  it("montre les outils d'un favori unique", () => {
    const selection = selectMenuGames({
      followed: [shatterpoint, magic],
      favoriteIds: [shatterpoint.id],
      defaults,
    });

    assert.equal(showsGameTools(selection), true);
  });

  it("montre les outils d'un jeu suivi unique, sans favori", () => {
    const selection = selectMenuGames({ followed: [magic], favoriteIds: [], defaults });

    assert.equal(showsGameTools(selection), true);
  });

  it("garde la liste dès qu'il y a deux jeux", () => {
    const selection = selectMenuGames({
      followed: [shatterpoint, magic],
      favoriteIds: [],
      defaults,
    });

    assert.equal(showsGameTools(selection), false);
  });

  it("ne réduit jamais un visiteur aux outils d'un jeu par défaut", () => {
    const selection = selectMenuGames({
      followed: [],
      favoriteIds: [],
      defaults: [defaults[0]],
    });

    assert.equal(selection.source, "defaults");
    assert.equal(showsGameTools(selection), false);
  });
});

describe("gameToolLinks", () => {
  it("n'ouvre que les outils activés par le jeu", () => {
    assert.deepEqual(
      gameToolLinks(magic).map((tool) => tool.key),
      ["hub", "cards", "decks", "deckChecker", "companion", "loop", "scanner", "collection"],
    );
  });

  it("ouvre decks, méta, actualités et quizz sous leurs propres fanions", () => {
    const game: NavGame = {
      id: "abc",
      name: "Shatterpoint",
      slug: "shatterpoint",
      features: { decks: true, meta: true, news: true, quizz: true },
    };

    assert.deepEqual(
      gameToolLinks(game).map((tool) => tool.href),
      [
        "/games/shatterpoint",
        "/games/shatterpoint/news",
        "/games/shatterpoint/decks",
        "/games/shatterpoint/meta",
        "/games/shatterpoint/quizz",
      ],
    );
  });

  it("mène le rapport de bataille au formulaire, par identifiant", () => {
    const battleReports = gameToolLinks(shatterpoint).find((tool) => tool.key === "battleReports");

    assert.equal(battleReports?.href, `/game-matches/new?gameId=${shatterpoint.id}`);
  });

  it("retombe sur l'identifiant quand le jeu n'a pas de slug", () => {
    const links = gameToolLinks({ id: "abc", name: "Sans slug", features: { rules: true } });

    assert.deepEqual(
      links.map((tool) => tool.href),
      ["/games/abc", "/games/abc/rules"],
    );
  });

  it("range personnages et campagnes dans « Ma table », la librairie dans « Découvrir »", () => {
    const teDeum: NavGame = {
      id: "td",
      name: "Te Deum",
      slug: "te-deum",
      features: { products: true, characters: true, campaigns: true, library: true },
    };

    assert.deepEqual(
      gameToolLinks(teDeum).map((tool) => [tool.key, tool.href, tool.group]),
      [
        ["hub", "/games/te-deum", "home"],
        ["characters", "/games/te-deum/characters", "myTable"],
        ["campaigns", "/games/te-deum/campaigns", "myTable"],
        ["products", "/games/te-deum/products", "discover"],
        ["library", "/games/te-deum/library", "discover"],
      ],
    );
    assert.deepEqual(
      shortcutToolLinks(teDeum, undefined).map((tool) => tool.key),
      ["characters", "library", "products"],
    );
  });

  it("rend au moins la fiche du jeu, même sans aucun fanion", () => {
    assert.deepEqual(
      gameToolLinks({ id: "abc", name: "Nu", slug: "nu" }),
      [{ key: "hub", href: "/games/nu", group: "home" }],
    );
  });
});

describe("menuToolLinks", () => {
  it("ne garde que les outils les plus utilisés, dans l'ordre du menu", () => {
    const game: NavGame = {
      id: "r",
      name: "Riftbound",
      slug: "riftbound",
      features: { cards: true, rules: true, decks: true, meta: true, play: true, quizz: true, news: true },
    };

    assert.deepEqual(
      menuToolLinks(game).map((tool) => tool.key),
      ["cards", "decks", "meta", "play", "rules"],
    );
  });
});

describe("shortcutToolLinks", () => {
  it("propose trois raccourcis, jamais l'outil courant", () => {
    assert.deepEqual(
      shortcutToolLinks(magic, "cards").map((tool) => tool.key),
      ["decks", "collection"],
    );
    assert.deepEqual(
      shortcutToolLinks({ ...magic, features: { ...magic.features, play: true, rules: true } }, "decks").map((tool) => tool.key),
      ["cards", "play", "collection"],
    );
  });
});
