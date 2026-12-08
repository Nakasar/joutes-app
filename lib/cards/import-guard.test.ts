import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ALL_FIELDS, changedFields, importFieldsFor, isHandled, manualFieldsToAdd, mergePrintings } from "./import-guard";

/**
 * Ce qu'un import de catalogue réécrit sur une carte déjà en base. Le point à
 * ne pas perdre : une carte ajoutée ou retouchée dans l'administration garde
 * ses saisies d'un import à l'autre.
 *
 * Exécution : `npm run test`.
 */

const imported = { id: "OGN001", name: "Ashe", image: "source.png", type: "Unit", domain: ["Calm"], energy: undefined };

describe("isHandled", () => {
  it("ne ménage pas une carte importée jamais retouchée", () => {
    assert.equal(isHandled({ id: "OGN001", source: "import" }), false);
    assert.equal(isHandled(undefined), false);
  });

  it("ménage une carte manuelle ou retouchée", () => {
    assert.equal(isHandled({ source: "manual" }), true);
    assert.equal(isHandled({ manuallyEditedAt: new Date() }), true);
    assert.equal(isHandled({ manualFields: ["name"] }), true);
  });
});

describe("importFieldsFor", () => {
  it("écrit une carte nouvelle en entier, sans les champs absents de la source", () => {
    assert.deepEqual(importFieldsFor(imported, undefined), {
      set: { id: "OGN001", name: "Ashe", image: "source.png", type: "Unit", domain: ["Calm"] },
      kept: [],
    });
  });

  it("n'écrit jamais la provenance", () => {
    const { set } = importFieldsFor({ ...imported, source: "import", manualFields: [] }, undefined);
    assert.equal("source" in set, false);
    assert.equal("manualFields" in set, false);
  });

  it("garde les champs retouchés et met les autres à jour", () => {
    const stored = { id: "OGN001", name: "Ashe", image: "corrigee.png", type: "Spell", manualFields: ["image"], manuallyEditedAt: new Date() };

    assert.deepEqual(importFieldsFor(imported, stored), {
      set: { id: "OGN001", name: "Ashe", type: "Unit", domain: ["Calm"] },
      kept: ["image"],
    });
  });

  it("ne réécrit rien de ce que porte une carte ajoutée à la main, et remplit les champs vides", () => {
    const stored = { id: "OGN001", name: "Ashe (spoiler)", image: "spoiler.png", source: "manual" };

    assert.deepEqual(importFieldsFor(imported, stored), {
      set: { type: "Unit", domain: ["Calm"] },
      kept: ["name", "image"],
    });
  });

  it("garde tout ce que porte une carte retouchée avant le suivi des champs", () => {
    const stored = { id: "OGN001", name: "Ashe", image: "corrigee.png", manuallyEditedAt: new Date() };

    assert.deepEqual(importFieldsFor(imported, stored), {
      set: { type: "Unit", domain: ["Calm"] },
      kept: ["image"],
    });
  });

  it("garde tout sur une carte marquée « * », même avec d'autres champs listés", () => {
    const stored = { id: "OGN001", image: "corrigee.png", name: "Ashe bis", manuallyEditedAt: new Date(), manualFields: [ALL_FIELDS, "name"] };

    assert.deepEqual(importFieldsFor(imported, stored).set, { type: "Unit", domain: ["Calm"] });
  });

  it("rend tous les champs à la source quand la liste suivie est vide", () => {
    const stored = { id: "OGN001", image: "src0.png", manuallyEditedAt: new Date(), manualFields: [] };

    assert.equal(importFieldsFor(imported, stored).set.image, "source.png");
  });

  it("laisse passer les champs que l'import fusionne lui-même", () => {
    const printings = [{ id: "promo", name: "Promo" }];
    const stored = { id: "OGN001", printings: [{ id: "alt", name: "Alt" }], manualFields: ["printings"] };

    const { set } = importFieldsFor({ id: "OGN001", printings }, stored, { alwaysWritten: ["printings"] });
    assert.deepEqual(set.printings, printings);
  });
});

describe("manualFieldsToAdd", () => {
  it("pose « * » sur une carte retouchée avant le suivi", () => {
    assert.deepEqual(manualFieldsToAdd({ manuallyEditedAt: new Date() }, ["name"]), [ALL_FIELDS, "name"]);
  });

  it("n'ajoute que les champs sur une carte déjà suivie", () => {
    assert.deepEqual(manualFieldsToAdd({ manuallyEditedAt: new Date(), manualFields: ["text"] }, ["name"]), ["name"]);
    assert.deepEqual(manualFieldsToAdd({ manuallyEditedAt: new Date() }, []), []);
  });
});

describe("mergePrintings", () => {
  const source = [{ id: "a", name: "A" }, { id: "b", name: "B" }];

  it("prend les variantes de la source quand personne n'y a touché", () => {
    const stored = { printings: [{ id: "a", name: "A" }, { id: "old", name: "Retirée par la source" }] };

    assert.deepEqual(mergePrintings(source, stored, 30), { printings: source, dropped: 0 });
  });

  it("garde la version retouchée et ajoute les nouvelles de la source", () => {
    const stored = { manualFields: ["printings"], printings: [{ id: "a", name: "A corrigée" }, { id: "promo", name: "Promo" }] };

    assert.deepEqual(mergePrintings(source, stored, 30).printings, [
      { id: "a", name: "A corrigée" },
      { id: "promo", name: "Promo" },
      { id: "b", name: "B" },
    ]);
  });

  it("fait passer les variantes de la base avant le plafond", () => {
    const stored = { manualFields: ["printings"], printings: [{ id: "promo", name: "Promo" }] };

    assert.deepEqual(mergePrintings(source, stored, 2), { printings: [{ id: "promo", name: "Promo" }, { id: "a", name: "A" }], dropped: 1 });
  });
});

describe("changedFields", () => {
  it("ne compte pas un champ vide retiré (foil décoché)", () => {
    assert.deepEqual(changedFields({ foil: false, text: "" }, {}, ["foil", "text"]), []);
  });

  it("ne retient que ce qui change vraiment", () => {
    const stored = { id: "OGN001", name: "Ashe", text: "ancien", domain: ["Calm"] };

    assert.deepEqual(changedFields(stored, { id: "OGN001", name: "Ashe", text: "nouveau", domain: ["Calm"] }), ["text"]);
  });

  it("retient les champs retirés qui existaient", () => {
    assert.deepEqual(changedFields({ image: "a.png", text: "t" }, {}, ["image", "power"]), ["image"]);
  });

  it("retient tout ce qui est écrit sur une carte sans document", () => {
    assert.deepEqual(changedFields(null, { name: "Ashe", manuallyEditedAt: new Date() }), ["name"]);
  });
});
