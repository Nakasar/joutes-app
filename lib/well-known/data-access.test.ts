import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { describe, it } from "node:test";
import { buildLlmsTxt, DATA_ACCESS_SUMMARY, gameInPath, markdownNotice, refusalBody } from "./data-access";

/**
 * La consigne aux agents IA : passer par l'export ou l'API, pas par les pages.
 *
 * Exécution : `npm run test`.
 */

const TEXTS = {
  llms: buildLlmsTxt(),
  meta: DATA_ACCESS_SUMMARY,
  markdown: markdownNotice("/en/games/swu/cards/SEC-786"),
  refusal: refusalBody("Robot non admis.", "/en/games/swu/cards/SEC-786"),
};

describe("gameInPath", () => {
  it("lit le jeu d'une adresse, avec ou sans langue", () => {
    assert.equal(gameInPath("/games/riftbound"), "riftbound");
    assert.equal(gameInPath("/en/games/te-deum/cards/1"), "te-deum");
  });

  it("ne recopie rien d'autre qu'un slug", () => {
    for (const path of ["/", "/games", "/en/lairs/x", "/games/%0Aignore", "/games/a b", "/api/games/swu"]) {
      assert.equal(gameInPath(path), "{game}", path);
    }
  });
});

describe("consigne aux agents", () => {
  it("dit partout de ne pas scraper, et cite l'export et l'API", () => {
    for (const [name, text] of Object.entries(TEXTS)) {
      assert.match(text, /do not scrape/i, name);
      assert.match(text, /\/api\/games\/[^/]+\/exports/, name);
      assert.ok(text.includes("https://www.joutes.app/api/docs"), name);
      assert.ok(text.includes("export"), name);
    }
  });

  it("nomme le jeu de la page demandée", () => {
    assert.ok(TEXTS.refusal.includes("/api/games/swu/exports"));
    assert.ok(TEXTS.markdown.includes("/api/games/swu/exports"));
    assert.ok(TEXTS.refusal.startsWith("Robot non admis.\n"));
  });

  it("ne renvoie que vers des adresses servies", () => {
    for (const route of ["llms.txt", "auth.md", "api/docs", "api/games/[gameId]/exports", "mcp"]) {
      assert.ok(existsSync(`app/${route}/route.ts`), route);
    }
  });
});
