import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  applyChanges,
  conflictsWith,
  decodeProposalCursor,
  diffProduct,
  editKindOf,
  encodeProposalCursor,
  errataChanges,
  isCreationKind,
  isProductKind,
  readErrataChanges,
  revertChanges,
  tally,
  type ProductSnapshot,
  patchSnapshot,
} from "./proposals.ts";
import {
  maxOpenProposals,
  rankOf,
  rankProgress,
  reviewerRights,
  effectiveReviewerRank,
  trustStatus,
} from "./reputation.ts";

/**
 * Les règles des contributions qui se vérifient sans base : rangs, poids des
 * avis, seuils, confiance, différences de fiche et annulation.
 *
 * Exécution : `npm run test`.
 */

const book: ProductSnapshot = {
  name: "Terreur sur l'Orient-Express Volume Un",
  kind: "book",
  setCode: "TOE",
  attributes: { pages: 312, language: "FR", category: "Supplément" },
};

describe("rangs", () => {
  it("suit les paliers validés", () => {
    assert.equal(rankOf(0), "page");
    assert.equal(rankOf(49), "page");
    assert.equal(rankOf(50), "squire");
    assert.equal(rankOf(199), "squire");
    assert.equal(rankOf(200), "knight");
    assert.equal(rankOf(600), "banneret");
    assert.equal(rankOf(1_500), "herald");
    assert.equal(rankOf(4_000), "constable");
    assert.equal(rankOf(-12), "page");
  });

  it("dit ce qui manque pour le rang suivant", () => {
    assert.deepEqual(rankProgress(164), { rank: "squire", next: "knight", toNext: 36, ratio: 114 / 150 });
    assert.equal(rankProgress(5_000).next, null);
    assert.equal(rankProgress(-10).toNext, 50);
  });

  it("donne des droits croissants", () => {
    assert.equal(reviewerRights("page").review, false);
    assert.deepEqual(
      [reviewerRights("squire").weight, reviewerRights("knight").weight, reviewerRights("banneret").weight],
      [1, 2, 3]
    );
    assert.equal(reviewerRights("squire").requestChanges, false);
    assert.equal(reviewerRights("knight").requestChanges, true);
    assert.equal(reviewerRights("banneret").revert, false);
    assert.equal(reviewerRights("herald").revert, true);
    assert.equal(reviewerRights("page", { admin: true }).admin, true);
    assert.equal(maxOpenProposals("page"), 20);
    assert.equal(maxOpenProposals("squire"), 50);
  });

  it("fait relire un modérateur comme un Banneret", () => {
    assert.equal(effectiveReviewerRank(0, true), "banneret");
    assert.equal(effectiveReviewerRank(2_000, true), "herald");
    assert.equal(effectiveReviewerRank(60, false), "squire");
  });
});

describe("décompte des avis", () => {
  it("publie à 3 et refuse à 3", () => {
    assert.equal(tally("product.edit", [{ verdict: "approve", weight: 2, rank: "knight" }]).outcome, "open");
    assert.equal(
      tally("product.edit", [
        { verdict: "approve", weight: 2, rank: "knight" },
        { verdict: "approve", weight: 1, rank: "squire" },
      ]).outcome,
      "publish"
    );
    assert.equal(tally("product.edit", [{ verdict: "reject", weight: 3, rank: "banneret" }]).outcome, "reject");
  });

  it("ne compte pas une demande de modifications", () => {
    const result = tally("product.edit", [{ verdict: "changes", weight: 2, rank: "knight" }]);
    assert.deepEqual([result.for, result.against, result.outcome], [0, 0, "open"]);
  });

  it("demande un Chevalier pour une création", () => {
    const squires = [1, 2, 3].map(() => ({ verdict: "approve" as const, weight: 1, rank: "squire" as const }));
    assert.equal(tally("product.create", squires).outcome, "waitingKnight");
    assert.equal(tally("product.cover", squires).outcome, "publish");
    assert.equal(
      tally("product.create", [...squires.slice(0, 1), { verdict: "approve", weight: 2, rank: "knight" }]).outcome,
      "publish"
    );
  });

  it("renvoie à un admin quand les avis sont partagés", () => {
    assert.equal(
      tally("product.edit", [
        { verdict: "approve", weight: 2, rank: "knight" },
        { verdict: "reject", weight: 2, rank: "knight" },
      ]).outcome,
      "disputed"
    );
  });
});

describe("confiance", () => {
  const now = new Date("2026-12-02T12:00:00Z");
  const old = new Date("2026-06-01T12:00:00Z");
  const base = { reputation: 250, accountCreatedAt: old, lastDecided: Array(20).fill(true), recentFailures: 0, revokedByAdmin: false, now };

  it("demande Chevalier, 90 jours et 90 %", () => {
    assert.equal(trustStatus(base).trusted, true);
    assert.equal(trustStatus({ ...base, reputation: 199 }).trusted, false);
    assert.equal(trustStatus({ ...base, accountCreatedAt: new Date("2026-10-01T12:00:00Z") }).trusted, false);
    const lastDecided = [false, false, ...Array(18).fill(true)];
    assert.equal(trustStatus({ ...base, lastDecided }).checks.rate, 0.9);
    assert.equal(trustStatus({ ...base, lastDecided, recentFailures: 0 }).trusted, true);
    assert.equal(trustStatus({ ...base, lastDecided: [false, false, false, ...Array(17).fill(true)] }).trusted, false);
  });

  it("tombe après deux refus en 30 jours, ou sur décision d'un admin", () => {
    assert.equal(trustStatus({ ...base, recentFailures: 2 }).trusted, false);
    assert.equal(trustStatus({ ...base, revokedByAdmin: true }).trusted, false);
    assert.equal(trustStatus({ ...base, lastDecided: [] }).trusted, false);
  });
});

describe("différences de fiche", () => {
  it("ne garde que les champs changés, vides compris", () => {
    const changes = diffProduct(book, {
      ...book,
      setCode: "",
      attributes: { ...book.attributes, pages: 320, isbn: "9782363288707", category: "Supplément" },
    });
    assert.deepEqual(changes, {
      setCode: { before: "TOE", after: null },
      "attributes.isbn": { before: null, after: "9782363288707" },
      "attributes.pages": { before: 312, after: 320 },
    });
  });

  it("traite une liste vide comme une absence", () => {
    assert.deepEqual(diffProduct(book, { ...book, attributes: { ...book.attributes, authors: [] } }), {});
  });

  it("donne toute la fiche pour une création", () => {
    const changes = diffProduct(null, { name: "Kingsport", kind: "book", attributes: { ean: "3558380000000" } });
    assert.deepEqual(Object.keys(changes), ["name", "kind", "attributes.ean"]);
    assert.equal(changes.name.before, null);
  });

  it("reconnaît une couverture et un code-barres", () => {
    assert.equal(editKindOf({ image: { before: null, after: "https://x/y.webp" } }), "product.cover");
    assert.equal(editKindOf({ "attributes.ean": { before: null, after: "1" } }), "product.code");
    assert.equal(
      editKindOf({ "attributes.ean": { before: null, after: "1" }, "attributes.pages": { before: 1, after: 2 } }),
      "product.edit"
    );
  });

  it("applique, signale les conflits et annule sans écraser", () => {
    const changes = diffProduct(book, { ...book, attributes: { ...book.attributes, pages: 320, isbn: "978" } });
    const published = applyChanges(book, changes);
    assert.equal(published.attributes.pages, 320);
    assert.deepEqual(conflictsWith(book, changes), []);

    // Quelqu'un retouche les pages pendant la relecture : la relecture le signale.
    assert.deepEqual(conflictsWith({ ...book, attributes: { ...book.attributes, pages: 316 } }, changes), ["attributes.pages"]);

    // Quelqu'un retouche les pages après la publication : l'annulation ne les écrase pas.
    const touched = { ...published, attributes: { ...published.attributes, pages: 330 } };
    const { snapshot, restored, skipped } = revertChanges(touched, changes);
    assert.deepEqual(restored, ["attributes.isbn"]);
    assert.deepEqual(skipped, ["attributes.pages"]);
    assert.equal(snapshot.attributes.isbn, undefined);
    assert.equal(snapshot.attributes.pages, 330);
  });
});

describe("curseur", () => {
  it("fait l'aller-retour et refuse l'illisible", () => {
    const cursor = { at: new Date("2026-12-02T10:00:00Z"), id: "64b7f0c2a1b2c3d4e5f60718" };
    assert.deepEqual(decodeProposalCursor(encodeProposalCursor(cursor)), cursor);
    assert.equal(decodeProposalCursor("abc~def"), null);
    assert.equal(decodeProposalCursor(undefined), null);
  });
});

describe("cartes et errata", () => {
  const card: ProductSnapshot = { name: "Jinx, Loose Cannon", kind: "", text: "Accelerate", attributes: { energy: 3, domain: ["Fury"] } };

  it("compare le texte d'une carte comme un champ de base", () => {
    const changes = diffProduct(card, { ...card, text: "[Accelerate]" });
    assert.deepEqual(Object.keys(changes), ["text"]);
    assert.equal(applyChanges(card, changes).text, "[Accelerate]");
    const reverted = revertChanges(applyChanges(card, changes), changes);
    assert.equal(reverted.snapshot.text, "Accelerate");
  });

  it("ne voit pas de type sur une carte", () => {
    assert.deepEqual(diffProduct(card, { ...card, attributes: { energy: 3, domain: ["Fury"] } }), {});
  });

  it("range un errata comme une création, et le relit à l'identique", () => {
    const input = {
      cardIds: ["OGN-001", "OGN-002"],
      type: "clarification" as const,
      details: "  Se résout avant les dégâts.  ",
      originalLang: "fr",
      errataDate: new Date("2026-11-30T00:00:00.000Z"),
      source: "https://example.com",
    };
    const changes = errataChanges(input);
    assert.ok(Object.values(changes).every((change) => change.before === null));
    assert.deepEqual(readErrataChanges(changes), { ...input, details: "Se résout avant les dégâts." });
  });

  it("refuse un errata incomplet", () => {
    const changes = errataChanges({ cardIds: ["OGN-001"], type: "errata", details: "x", originalLang: "fr", errataDate: new Date("2026-11-30") });
    delete changes.cardIds;
    assert.equal(readErrataChanges(changes), null);
  });

  it("classe les types", () => {
    assert.equal(isCreationKind("errata"), true);
    assert.equal(isCreationKind("card.edit"), false);
    assert.equal(isProductKind("card.translation"), false);
    assert.equal(tally("errata", [{ verdict: "approve", weight: 1, rank: "squire" }, { verdict: "approve", weight: 2, rank: "knight" }]).outcome, "publish");
  });
});

describe("fiche partielle", () => {
  it("garde ce qui n'est pas envoyé et vide ce qui vaut null", () => {
    const current = { name: "Lame", kind: "", text: "Inflige 2.", attributes: { cost: 3, type: "Unit", tags: ["a"] } };
    const next = patchSnapshot(current, { name: "Lame fixe", attributes: { cost: 4, tags: null } });
    assert.deepEqual(next, { name: "Lame fixe", kind: "", text: "Inflige 2.", attributes: { cost: 4, type: "Unit" } });
    assert.deepEqual(current.attributes, { cost: 3, type: "Unit", tags: ["a"] });
  });
});
