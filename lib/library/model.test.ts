import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { collectionPatchSchema, resourcePatchSchema } from "../schemas/library.schema.ts";

import {
  FREE_QUOTA_BYTES,
  MAX_FILE_BYTES,
  SUBSCRIBER_QUOTA_BYTES,
  allowedUploadBytes,
  averageRating,
  canReadCollection,
  canReadResource,
  fileKindOf,
  nextResourceStatus,
  formatBytes,
  isListed,
  nextVersionNumber,
  publicBody,
  quotaFor,
  safeFileName,
  sniffFileKind,
  splitGmBlocks,
} from "./model.ts";

describe("quotas", () => {
  it("50 Mo sans abonnement, 1 Go avec Pro ou Expert", () => {
    assert.equal(quotaFor([]), FREE_QUOTA_BYTES);
    assert.equal(quotaFor(["supporter"]), FREE_QUOTA_BYTES);
    assert.equal(quotaFor(["pro"]), SUBSCRIBER_QUOTA_BYTES);
    assert.equal(quotaFor(["expert"]), SUBSCRIBER_QUOTA_BYTES);
    assert.equal(FREE_QUOTA_BYTES, 50 * 1024 * 1024);
    assert.equal(SUBSCRIBER_QUOTA_BYTES, 1024 * 1024 * 1024);
  });

  it("un dépôt ne dépasse ni le plafond par fichier ni ce qui reste", () => {
    assert.equal(allowedUploadBytes(0, FREE_QUOTA_BYTES), MAX_FILE_BYTES);
    assert.equal(allowedUploadBytes(FREE_QUOTA_BYTES - 1000, FREE_QUOTA_BYTES), 1000);
    assert.equal(allowedUploadBytes(FREE_QUOTA_BYTES + 5, FREE_QUOTA_BYTES), 0);
  });
});

describe("fichiers", () => {
  it("reconnaît PDF, ZIP et images par leurs premiers octets", () => {
    assert.equal(sniffFileKind(new TextEncoder().encode("%PDF-1.7 ...")), "pdf");
    assert.equal(sniffFileKind(new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0])), "zip");
    assert.equal(sniffFileKind(new Uint8Array([0xff, 0xd8, 0xff, 0xe0])), "image");
    assert.equal(sniffFileKind(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])), "image");
    assert.equal(sniffFileKind(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 ")), "image");
    assert.equal(sniffFileKind(new TextEncoder().encode("<html>")), null);
  });

  it("refuse les types non prévus", () => {
    assert.equal(fileKindOf("application/pdf"), "pdf");
    assert.equal(fileKindOf("image/webp"), "image");
    assert.equal(fileKindOf("text/html"), null);
    assert.equal(fileKindOf("image/svg+xml"), null);
  });

  it("nettoie les noms de fichiers", () => {
    assert.equal(safeFileName("../../Le Phare de Kerdonis (v1.3).pdf"), "Le-Phare-de-Kerdonis-v1.3-.pdf");
    assert.equal(safeFileName("Écran du MJ.pdf"), "Ecran-du-MJ.pdf");
    assert.equal(safeFileName("..."), "fichier");
  });

  it("écrit les tailles à la française", () => {
    assert.equal(formatBytes(4.2 * 1024 * 1024).replace(/\s/g, " "), "4,2 Mo");
    assert.equal(formatBytes(830 * 1024).replace(/\s/g, " "), "830 Ko");
  });
});

describe("relecture des PDF et ZIP", () => {
  const pdf = (day: number) => ({ kind: "pdf" as const, uploadedAt: new Date(Date.UTC(2026, 11, day)) });
  const low = { lowReputation: true, edited: true };

  it("un PDF ajouté en privé attend la relecture quand la ressource devient publique", () => {
    const draft = { visibility: "private" as const, status: "published" as const, files: [pdf(1)] };
    assert.equal(nextResourceStatus(draft, low), "published");
    assert.equal(nextResourceStatus({ ...draft, visibility: "public" }, low), "pending");
    assert.equal(nextResourceStatus({ ...draft, visibility: "unlisted" }, low), "pending");
  });

  it("un PDF relu ne repasse pas en relecture ; un PDF ajouté après, si", () => {
    const reviewed = { visibility: "public" as const, status: "published" as const, files: [pdf(1)], filesReviewedAt: new Date(Date.UTC(2026, 11, 2)) };
    assert.equal(nextResourceStatus(reviewed, low), "published");
    assert.equal(nextResourceStatus({ ...reviewed, files: [pdf(1), pdf(3)] }, low), "pending");
  });

  it("un compte réputé, une image, ou une ressource refusée non modifiée", () => {
    const shown = { visibility: "public" as const, status: "published" as const, files: [pdf(1)] };
    assert.equal(nextResourceStatus(shown, { lowReputation: false, edited: true }), "published");
    assert.equal(nextResourceStatus({ ...shown, files: [{ kind: "image" as const, uploadedAt: new Date() }] }, low), "published");
    assert.equal(nextResourceStatus({ ...shown, status: "rejected" }, { lowReputation: true, edited: false }), "rejected");
    assert.equal(nextResourceStatus({ ...shown, status: "rejected" }, low), "pending");
  });
});

describe("qui lit quoi", () => {
  const base = { authorId: "a", status: "published" as const };

  it("publique : tout le monde ; par lien : avec la clé ; privée : l'auteur", () => {
    assert.ok(canReadResource({ ...base, visibility: "public" }, {}));
    const unlisted = { ...base, visibility: "unlisted" as const, shareKey: "k1" };
    assert.ok(!canReadResource(unlisted, {}));
    assert.ok(!canReadResource(unlisted, { shareKey: "k2" }));
    assert.ok(canReadResource(unlisted, { shareKey: "k1" }));
    assert.ok(canReadResource(unlisted, {}, { unlocked: true }));
    assert.ok(!canReadResource({ ...base, visibility: "unlisted" }, { shareKey: "" }));
    assert.ok(canReadResource(unlisted, { userId: "a" }));
    assert.ok(!canReadResource({ ...base, visibility: "private" }, { userId: "b" }));
    assert.ok(canReadResource({ ...base, visibility: "private" }, { userId: "a" }));
  });

  it("groupe : les membres seulement", () => {
    const resource = { ...base, visibility: "group" as const, playGroupId: "g" };
    assert.ok(canReadResource(resource, { userId: "b", playGroupIds: ["g"] }));
    assert.ok(!canReadResource(resource, { userId: "b", playGroupIds: ["h"] }));
  });

  it("en relecture : l'auteur et les modérateurs", () => {
    const resource = { ...base, visibility: "public" as const, status: "pending" as const };
    assert.ok(!canReadResource(resource, { userId: "b" }));
    assert.ok(canReadResource(resource, { userId: "a" }));
    assert.ok(canReadResource(resource, { moderator: true }));
    assert.ok(!isListed(resource));
  });

  it("collections privées : leur propriétaire", () => {
    assert.ok(!canReadCollection({ ownerId: "a", visibility: "unlisted", shareKey: "k" }, {}));
    assert.ok(canReadCollection({ ownerId: "a", visibility: "unlisted", shareKey: "k" }, { shareKey: "k" }));
    assert.ok(!canReadCollection({ ownerId: "a", visibility: "private" }, { userId: "b" }));
  });
});

describe("corps et versions", () => {
  it("isole les passages du meneur", () => {
    const body = "## Accroche\nTexte.\n\n:::meneur\nLe secret.\n:::\n\nSuite.";
    assert.deepEqual(splitGmBlocks(body), [
      { gm: false, text: "## Accroche\nTexte." },
      { gm: true, text: "Le secret." },
      { gm: false, text: "Suite." },
    ]);
    assert.equal(publicBody(body), "## Accroche\nTexte.\n\nSuite.");
  });

  it("un bloc jamais fermé reste caché jusqu'au bout", () => {
    assert.deepEqual(splitGmBlocks("Avant\n:::mj\nTout le reste"), [
      { gm: false, text: "Avant" },
      { gm: true, text: "Tout le reste" },
    ]);
  });

  it("propose la version suivante", () => {
    assert.equal(nextVersionNumber("1.3"), "1.4");
    assert.equal(nextVersionNumber("2"), "2.1");
    assert.equal(nextVersionNumber("bêta"), "1.0");
  });

  it("arrondit la note moyenne", () => {
    assert.equal(averageRating({ reviewCount: 0, ratingSum: 0 }), undefined);
    assert.equal(averageRating({ reviewCount: 3, ratingSum: 14 }), 4.7);
  });
});

it("une modification partielle ne remet pas les valeurs par défaut", () => {
  assert.deepEqual(resourcePatchSchema.parse({ title: "x" }), { title: "x" });
  assert.deepEqual(collectionPatchSchema.parse({ title: "x" }), { title: "x" });
});
