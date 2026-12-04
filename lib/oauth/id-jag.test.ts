import assert from "node:assert/strict";
import { before, describe, it } from "node:test";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey } from "jose";
import { IdJagError, issuerMetadataUrls, remoteKeyFor, verifyIdJag, type TrustedIssuer } from "./id-jag";

const ISSUER = "https://identity.anthropic.com/issuers/org_test";
const AUDIENCE = "https://joutes.test/api/auth";
const CLIENT = "https://claude.ai/oauth/claude-client.json";

let privateKey: CryptoKey;
let otherKey: CryptoKey;
let keys: JWTVerifyGetKey;

before(async () => {
  const pair = await generateKeyPair("ES256");
  privateKey = pair.privateKey;
  otherKey = (await generateKeyPair("ES256")).privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "ES256" };
  keys = createLocalJWKSet({ keys: [jwk] });
});

type Overrides = { header?: Record<string, unknown>; claims?: Record<string, unknown>; key?: CryptoKey; ttl?: number; aud?: string | string[] };

async function assertion({ header = {}, claims = {}, key, ttl = 300, aud = AUDIENCE }: Overrides = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    jti: "jti-1",
    sub: "user-123",
    email: "Kevin@Example.com",
    client_id: CLIENT,
    scope: "openid email",
    resource: "https://joutes.test/",
    ...claims,
  })
    .setProtectedHeader({ alg: "ES256", kid: "k1", typ: "oauth-id-jag+jwt", ...header })
    .setIssuer(ISSUER)
    .setAudience(aud)
    .setIssuedAt(now)
    .setExpirationTime(now + ttl)
    .sign(key ?? privateKey);
}

function verify(token: string, trusted: Partial<TrustedIssuer> | null = {}, requestClientId?: string) {
  return verifyIdJag(token, {
    audience: AUDIENCE,
    findTrustedIssuer: async (iss) => (trusted && iss === ISSUER ? { issuer: ISSUER, ...trusted } : null),
    keyFor: async () => keys,
    requestClientId,
  });
}

async function rejects(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: unknown) => error instanceof IdJagError && error.code === code);
}

describe("vérification d'une assertion ID-JAG", () => {
  it("accepte une assertion valide et rend ce qu'elle affirme", async () => {
    const claims = await verify(await assertion(), {}, CLIENT);
    assert.equal(claims.issuer, ISSUER);
    assert.equal(claims.subject, "user-123");
    assert.equal(claims.email, "kevin@example.com");
    assert.equal(claims.clientId, CLIENT);
    assert.deepEqual(claims.scopes, ["openid", "email"]);
    assert.deepEqual(claims.resources, ["https://joutes.test/"]);
  });

  it("refuse un émetteur qui n'est pas de confiance", async () => {
    await rejects(verify(await assertion(), null), "invalid_grant");
  });

  it("refuse une signature d'une autre clé", async () => {
    await rejects(verify(await assertion({ key: otherKey })), "invalid_grant");
  });

  it("refuse un autre type de JWT (un id_token, par exemple)", async () => {
    await rejects(verify(await assertion({ header: { typ: "JWT" } })), "invalid_grant");
  });

  it("refuse une assertion destinée à un autre serveur", async () => {
    await rejects(verify(await assertion({ aud: "https://ailleurs.test" })), "invalid_grant");
    await rejects(verify(await assertion({ aud: [AUDIENCE, "https://ailleurs.test"] })), "invalid_grant");
  });

  it("refuse une assertion expirée ou trop longue", async () => {
    await rejects(verify(await assertion({ ttl: -600 })), "invalid_grant");
    await rejects(verify(await assertion({ ttl: 7 * 24 * 3600 })), "invalid_grant");
  });

  it("exige que le client de la requête soit celui de l'assertion", async () => {
    await rejects(verify(await assertion(), {}, "un-autre-client"), "invalid_grant");
  });

  it("applique la liste de clients de l'émetteur", async () => {
    await rejects(verify(await assertion(), { allowedClientIds: ["seul-client"] }), "invalid_client");
    const claims = await verify(await assertion(), { allowedClientIds: [CLIENT] });
    assert.equal(claims.clientId, CLIENT);
  });

  it("applique les domaines d'adresse de l'émetteur", async () => {
    await rejects(verify(await assertion(), { emailDomains: ["joutes.app"] }), "access_denied");
    const claims = await verify(await assertion(), { emailDomains: ["EXAMPLE.com"] });
    assert.equal(claims.email, "kevin@example.com");
  });

  it("refuse une assertion sans adresse ou à l'adresse non vérifiée", async () => {
    await rejects(verify(await assertion({ claims: { email: undefined } })), "access_denied");
    await rejects(verify(await assertion({ claims: { email_verified: false } })), "access_denied");
  });

  it("exige le locataire quand l'émetteur en déclare un", async () => {
    await rejects(verify(await assertion(), { tenant: "joutes" }), "invalid_grant");
    const claims = await verify(await assertion({ claims: { aud_tenant: "joutes" } }), { tenant: "joutes" });
    assert.equal(claims.subject, "user-123");
  });
});

describe("découverte des clés d'un émetteur", () => {
  it("cherche les métadonnées RFC 8414 puis OpenID", () => {
    assert.deepEqual(issuerMetadataUrls(ISSUER), [
      "https://identity.anthropic.com/.well-known/oauth-authorization-server/issuers/org_test",
      "https://identity.anthropic.com/issuers/org_test/.well-known/openid-configuration",
      "https://identity.anthropic.com/.well-known/openid-configuration/issuers/org_test",
    ]);
  });

  it("refuse des métadonnées qui annoncent un autre émetteur", async () => {
    const fakeFetch = (async () =>
      new Response(JSON.stringify({ issuer: "https://autre.test", jwks_uri: "https://autre.test/jwks" }))) as typeof fetch;
    await assert.rejects(remoteKeyFor({ issuer: "https://menteur.test/issuers/x" }, fakeFetch), IdJagError);
  });
});
