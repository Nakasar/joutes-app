import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { compareDeckCheck, type DeckCheckIdentity, type DeckCheckSeenCard } from "./compare";
import { parseDeckCheckList } from "./list";
import { cardIdentities } from "./identities";
import { cardTitleOf, normalizeCardName } from "./names";

const SWU: DeckCheckIdentity[] = [
  { key: "proliferation", name: "Proliferation", aliases: ["Prolifération"] },
  { key: "rancor", name: "Boba Fett's Rancor", aliases: ["Rancor de Boba Fett"] },
  { key: "typho", name: "Captain Typho, Protector of Padmé", aliases: [] },
  { key: "windu", name: "Mace Windu, Vaapad Form Master", aliases: [] },
  { key: "windu2", name: "Mace Windu, Party Crasher", aliases: [] },
  { key: "blue", name: "Blue Leader, Scarif Air Support", aliases: [] },
  { key: "red", name: "Red Five, Running the Trench", aliases: [] },
  { key: "redsq", name: "Red Squadron X-Wing", aliases: [] },
];

function seen(...titles: (string | [string, Partial<DeckCheckSeenCard>])[]): DeckCheckSeenCard[] {
  return titles.map((t) =>
    typeof t === "string" ? { title: t, photo: 1, legible: true } : { title: t[0], photo: 1, legible: true, ...t[1] }
  );
}

describe("noms", () => {
  it("ramène accents, apostrophes et ponctuation à une forme commune", () => {
    assert.equal(normalizeCardName("Boba Fett’s Rancor"), normalizeCardName("boba fett's rancor"));
    assert.equal(normalizeCardName("Prolifération"), "proliferation");
    assert.equal(normalizeCardName("Qui-Gon Jinn"), "qui gon jinn");
  });

  it("retire le sous-titre, quel que soit le séparateur", () => {
    assert.equal(cardTitleOf("Luke Skywalker, Faithful Friend"), "Luke Skywalker");
    assert.equal(cardTitleOf("Luke Skywalker - Faithful Friend"), "Luke Skywalker");
    assert.equal(cardTitleOf("Luke Skywalker | Faithful Friend"), "Luke Skywalker");
    assert.equal(cardTitleOf("Qui-Gon Jinn"), "Qui-Gon Jinn");
  });
});

describe("liste", () => {
  it("lit quantités, sections et intitulés sur la même ligne", () => {
    const lines = parseDeckCheckList(
      ["Leader : Captain Typho | Protector of Padmé", "Deck (50)", "3x Proliferation", "Boba Fett's Rancor x2", "1 Mace Windu", "3 Proliferation"].join("\n")
    );
    assert.deepEqual(lines, [
      { name: "Captain Typho | Protector of Padmé", quantity: 1, section: "leader" },
      { name: "Proliferation", quantity: 6, section: "deck" },
      { name: "Boba Fett's Rancor", quantity: 2, section: "deck" },
      { name: "Mace Windu", quantity: 1, section: "deck" },
    ]);
  });
});

describe("comparaison", () => {
  it("rattache une carte lue dans une autre langue et la déclare conforme", () => {
    const result = compareDeckCheck(SWU, parseDeckCheckList("2 Boba Fett's Rancor"), seen("Rancor de Boba Fett", "Boba Fett's Rancor"));
    assert.equal(result.conform, true);
    assert.deepEqual(result.renamed, [{ read: "Rancor de Boba Fett", name: "Boba Fett's Rancor" }]);
  });

  it("compte manquantes et cartes en trop", () => {
    const result = compareDeckCheck(
      SWU,
      parseDeckCheckList("3 Blue Leader, Scarif Air Support\n1 Mace Windu, Vaapad Form Master"),
      seen("Blue Leader", "Blue Leader", "Mace Windu", "Mace Windu")
    );
    assert.equal(result.missing, 1);
    assert.equal(result.extra, 1);
    assert.equal(result.conform, false);
    const windu = result.rows.find((r) => r.key === "windu");
    assert.deepEqual(windu && { listed: windu.listed, seen: windu.seen, status: windu.status }, { listed: 1, seen: 2, status: "extra" });
  });

  it("tolère une faute de lecture parmi les cartes de la liste", () => {
    const result = compareDeckCheck(SWU, parseDeckCheckList("1 Boba Fett's Rancor"), seen("Boba Fet's Rancr"));
    assert.equal(result.conform, true);
  });

  it("ne rattache pas un titre illisible et propose les cartes de la liste qui commencent pareil", () => {
    const result = compareDeckCheck(
      SWU,
      parseDeckCheckList("1 Red Five\n1 Red Squadron X-Wing\n1 Proliferation"),
      seen(["Red …", { legible: false, column: 3 }], "Red Squadron X-Wing", "Proliferation")
    );
    assert.equal(result.doubts.length, 1);
    assert.deepEqual(result.doubts[0].candidates.map((c) => c.key).sort(), ["red", "redsq"]);
    assert.equal(result.conform, false);
  });

  it("applique la correction de l'arbitre", () => {
    const result = compareDeckCheck(
      SWU,
      parseDeckCheckList("1 Red Five\n1 Proliferation"),
      seen(["Red …", { legible: false, forcedKey: "red" }], "Proliferation")
    );
    assert.equal(result.conform, true);
  });

  it("un titre seul partagé par deux cartes de la liste va à celle qui en manque", () => {
    const result = compareDeckCheck(
      SWU,
      parseDeckCheckList("1 Mace Windu, Vaapad Form Master\n1 Mace Windu, Party Crasher"),
      seen("Mace Windu, Party Crasher", "Mace Windu")
    );
    assert.equal(result.conform, true);
  });

  it("garde un nom inconnu du catalogue et le confirme s'il est lu pareil", () => {
    const result = compareDeckCheck(SWU, parseDeckCheckList("2 Nouvelle Carte"), seen("Nouvelle carte", "Nouvelle Carte"));
    assert.deepEqual(result.unknownListNames, ["Nouvelle Carte"]);
    assert.equal(result.conform, true);
  });

  it("une liste qui ne nomme que le titre accepte la carte lue en entier", () => {
    const result = compareDeckCheck(SWU, parseDeckCheckList("1 Mace Windu"), seen("Mace Windu, Party Crasher"));
    assert.equal(result.conform, true);
  });
});

describe("catalogue", () => {
  it("garde distinctes deux cartes Cyberpunk de même nom et de sous-titres différents", () => {
    const identities = cardIdentities([
      { name: "Johnny Silverhand", subname: "Rockerboy", lang: "en" },
      { name: "Johnny Silverhand", subname: "Samurai Frontman", lang: "en" },
    ]);
    assert.equal(identities.length, 2);
    const result = compareDeckCheck(
      identities,
      parseDeckCheckList("2 Johnny Silverhand, Rockerboy"),
      seen("Johnny Silverhand, Rockerboy", "Johnny Silverhand, Samurai Frontman")
    );
    assert.equal(result.missing, 1);
    assert.equal(result.extra, 1);
    assert.equal(result.conform, false);
  });
});

describe("sous-titres", () => {
  it("ne confond pas deux versions d'un même personnage", () => {
    const result = compareDeckCheck(
      SWU,
      parseDeckCheckList("1 Mace Windu, Vaapad Form Master"),
      seen("Mace Windu, Party Crasher")
    );
    assert.equal(result.missing, 1);
    assert.equal(result.extra, 1);
    assert.equal(result.conform, false);
  });
});
