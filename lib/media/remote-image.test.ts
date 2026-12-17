import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkImageUrl, decodeImageData, fetchRemoteImage, isPrivateHost, readImageSource } from "./remote-image";

/**
 * Tests de la lecture d'une image donnée par adresse ou en base64 (outil MCP
 * admin_set_game_image). L'enjeu : le format se lit dans les octets, le poids
 * est plafonné, et le serveur ne télécharge jamais une adresse interne, même
 * au bout d'une redirection.
 *
 * Exécution : `npm run test`.
 */

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const options = { kinds: ["png", "jpeg", "webp"] as ("png" | "jpeg" | "webp")[], maxMegabytes: 1 };

const respond = (status: number, body?: Uint8Array, headers: Record<string, string> = {}) =>
  new Response(body ? Buffer.from(body) : null, { status, headers });

describe("isPrivateHost", () => {
  it("refuse la machine et les réseaux privés", () => {
    for (const host of ["localhost", "api.localhost", "10.1.2.3", "127.0.0.1", "169.254.169.254", "172.16.0.1", "192.168.1.1", "[::1]", "::ffff:10.0.0.1", "fd00::1", "metadata.internal"]) {
      assert.equal(isPrivateHost(host), true, host);
    }
  });
  it("laisse passer les hôtes publics", () => {
    for (const host of ["raw.githubusercontent.com", "8.8.8.8", "172.32.0.1", "2606:4700::1111"]) {
      assert.equal(isPrivateHost(host), false, host);
    }
  });
});

describe("checkImageUrl", () => {
  it("exige https, sans identifiants ni port", () => {
    assert.ok("error" in checkImageUrl("http://exemple.fr/a.png"));
    assert.ok("error" in checkImageUrl("https://moi:secret@exemple.fr/a.png"));
    assert.ok("error" in checkImageUrl("https://exemple.fr:8443/a.png"));
    assert.ok("error" in checkImageUrl("pas une adresse"));
    assert.ok("url" in checkImageUrl("https://exemple.fr/a.png"));
  });
});

describe("decodeImageData", () => {
  it("lit le base64 avec ou sans préfixe data:", () => {
    const b64 = Buffer.from(PNG).toString("base64");
    assert.deepEqual(decodeImageData(b64), PNG);
    assert.deepEqual(decodeImageData(`data:image/png;base64,${b64}`), PNG);
    assert.equal(decodeImageData("pas du base64 !"), null);
  });
});

describe("readImageSource", () => {
  it("demande une seule source", async () => {
    assert.ok("error" in (await readImageSource({}, options)));
    assert.ok("error" in (await readImageSource({ url: "https://a.fr/x.png", data: "AAAA" }, options)));
  });

  it("reconnaît le format aux octets, pas au préfixe annoncé", async () => {
    const image = await readImageSource({ data: `data:image/jpeg;base64,${Buffer.from(PNG).toString("base64")}` }, options);
    assert.ok(!("error" in image));
    assert.equal(image.kind, "png");
    assert.equal(image.contentType, "image/png");
  });

  it("refuse ce qui n'est pas une image", async () => {
    const image = await readImageSource({ data: Buffer.from("<svg></svg>").toString("base64") }, options);
    assert.ok("error" in image);
  });
});

describe("fetchRemoteImage", () => {
  it("télécharge une image publique", async () => {
    const image = await fetchRemoteImage("https://exemple.fr/a.png", { ...options, fetchImpl: async () => respond(200, PNG) });
    assert.ok(!("error" in image));
    assert.deepEqual(image.bytes, PNG);
  });

  it("revérifie l'hôte après une redirection", async () => {
    const seen: string[] = [];
    const fetchImpl = (async (url: URL) => {
      seen.push(url.toString());
      return respond(302, undefined, { location: "https://169.254.169.254/latest/meta-data" });
    }) as unknown as typeof fetch;
    const image = await fetchRemoteImage("https://exemple.fr/a.png", { ...options, fetchImpl });
    assert.ok("error" in image);
    assert.deepEqual(seen, ["https://exemple.fr/a.png"]);
  });

  it("coupe une image trop lourde", async () => {
    const big = new Uint8Array(1024 * 1024 + 1);
    big.set(PNG);
    const image = await fetchRemoteImage("https://exemple.fr/a.png", { ...options, fetchImpl: async () => respond(200, big) });
    assert.ok("error" in image);
    assert.match(image.error, /trop volumineuse/);
  });

  it("rapporte une réponse en erreur", async () => {
    const image = await fetchRemoteImage("https://exemple.fr/a.png", { ...options, fetchImpl: async () => respond(404) });
    assert.ok("error" in image);
    assert.match(image.error, /404/);
  });
});
