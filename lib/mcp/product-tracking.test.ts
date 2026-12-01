import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeCommunity, describeEditorInfo, describeTracking } from "./product-tracking.ts";
import { readEditorInfo } from "../products/editor-info.ts";

describe("textes MCP du suivi", () => {
  it("tait le résumé pour le MJ sauf demande", () => {
    const info = readEditorInfo({ summary: "Arkham, 1925.", gmSummary: "Le majordome.", sessionsMin: 2, sessionsMax: 3 });
    const hidden = describeEditorInfo(info).join("\n");
    assert.match(hidden, /2–3 séance/);
    assert.doesNotMatch(hidden, /majordome/);
    assert.match(describeEditorInfo(info, { withGmSummary: true }).join("\n"), /majordome/);
  });

  it("dit « lu » pour un livre qui n'est pas une aventure", () => {
    const text = describeTracking({ key: "k", status: "done", parts: [], plays: [] }, { adventure: false, scenarios: [] });
    assert.match(text, /Mon suivi : lu\./);
  });

  it("compte les scénarios cochés et liste les parties", () => {
    const text = describeTracking(
      {
        key: "k",
        status: "inProgress",
        parts: ["A"],
        plays: [{ id: "p1", role: "gm", outcome: "finished", minutes: 220, sessions: 2, rating: 4, createdAt: "x" }],
      },
      { adventure: true, scenarios: ["A", "B"] },
    );
    assert.match(text, /Scénarios joués : 1\/2 \(A\)/);
    assert.match(text, /\[p1\] en MJ · 2 séances · 3 h 40 · terminée · 4\/5/);
  });

  it("se tait sans membre", () => {
    assert.equal(describeCommunity(null, true), null);
    assert.match(
      describeCommunity({ members: 4, gms: 1, plays: 5, reviews: 3, rating: 4.3, minutes: 600, tags: [{ tag: "replay", count: 2 }] }, true)!,
      /Joué par 4 membres de Joutes \(dont 1 en MJ\).*10 h.*4,3\/5 sur 3 avis — à rejouer \(2\)/,
    );
  });
});
