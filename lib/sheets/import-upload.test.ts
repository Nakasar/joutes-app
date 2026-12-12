import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { importFileName, importFolderFor } from "./import-upload.ts";

describe("dépôt des fichiers d'import", () => {
  it("range les fichiers dans le dossier du compte, sans chemin ni caractère exotique", () => {
    assert.equal(importFolderFor("u1"), "sheet-imports/u1/");
    assert.equal(importFileName("../../Fiche d'Élise (scan).jpg"), "Fiche-d-Elise-scan-.jpg");
    assert.equal(importFileName("IMG_2034.HEIC.jpeg"), "IMG_2034.HEIC.jpeg");
    assert.equal(importFileName("../"), "fiche");
    assert.ok(!importFileName("a/b/c.png").includes("/"));
  });
});
