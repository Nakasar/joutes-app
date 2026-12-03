import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { describeOutcome, describeProposal, describeProposalLine, describeStanding } from "./contributions.ts";

/** Ce que lit un assistant des contributions. Exécution : `npm run test`. */

const proposal = {
  id: "665f00000000000000000001",
  kind: "card.translation" as const,
  status: "changesRequested" as const,
  gameName: "Riftbound",
  targetName: "Jinx, Loose Cannon",
  lang: "fr",
  changes: { name: { before: null, after: "Jinx, Canon lâché" }, text: { before: "Ancien", after: "Nouveau" } },
  source: "Carte en main",
  score: { for: 0, against: 0 },
  createdAt: new Date("2026-12-01T10:00:00Z"),
  decision: { message: "Le nom officiel est autre.", dueAt: new Date("2026-12-15T10:00:00Z") },
  author: { name: "Lina#4821", rank: "knight" as const },
};

describe("contributions dans le MCP", () => {
  it("résume une proposition renvoyée avec ce qu'il faut corriger", () => {
    const line = describeProposalLine(proposal);
    assert.match(line, /Traduction · Jinx, Loose Cannon → fr \(Riftbound\) · À corriger/);
    assert.match(line, /avant le 2026-12-15 : « Le nom officiel est autre. »/);
  });

  it("montre chaque champ avant et après", () => {
    const text = describeProposal(proposal);
    assert.match(text, /Auteur : Lina#4821 \(Chevalier\)/);
    assert.match(text, /- name : Jinx, Canon lâché/);
    assert.match(text, /- text : Ancien → Nouveau/);
  });

  it("dit ce qui manque pour la confiance", () => {
    const text = describeStanding({
      reputation: 120,
      rank: "squire",
      next: "knight",
      toNext: 80,
      published: 14,
      reviews: 30,
      trusted: false,
      trustMissing: ["atteindre Chevalier"],
      rights: { review: true, weight: 1, requestChanges: false, revert: false },
      admin: false,
      counts: { pending: 2, published: 14 },
      position: 7,
    });
    assert.match(text, /Écuyer · 120 Réputation · 7e au classement/);
    assert.match(text, /Pas encore en confiance : atteindre Chevalier/);
    assert.match(text, /en relecture 2, publiée 14/);
  });

  it("annonce une publication directe et ses points", () => {
    assert.match(describeOutcome({ id: "x", status: "published", points: 3, kind: "card.edit", fields: 1 }), /publiée tout de suite.*\+3 Réputation/);
    assert.match(describeOutcome({ id: "x", status: "pending", points: 0, kind: "errata", fields: 5 }), /envoyée en relecture \(5 champs\)/);
  });
});
