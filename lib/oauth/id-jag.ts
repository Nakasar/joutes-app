/**
 * Vérification d'un ID-JAG (Identity Assertion JWT Authorization Grant).
 *
 * C'est l'assertion que Claude présente pour l'« auto-connect » de ses
 * organisations : au lieu de faire passer chaque membre par la page de
 * consentement de Joutes, Claude signe pour lui un JWT qui dit « cette
 * personne, de cette adresse, est membre de notre organisation », et l'échange
 * au point de jeton de Joutes contre un jeton d'accès au MCP.
 *
 * Références :
 * - draft-ietf-oauth-identity-assertion-authz-grant (révision -06), §3 (forme
 *   de l'assertion) et §4.4.1 (ce que le serveur d'autorisation vérifie) ;
 * - extension MCP « Enterprise-Managed Authorization »
 *   (`io.modelcontextprotocol/enterprise-managed-authorization`, 2026-07-28) ;
 * - https://support.claude.com/en/articles/15537633 (côté organisation Claude).
 *
 * Ce module ne touche ni à la base ni à better-auth : il dit si une assertion
 * est recevable et ce qu'elle affirme. La décision de confiance (quels
 * émetteurs, quels clients) lui est passée par l'appelant.
 */

import {
  createRemoteJWKSet,
  decodeJwt,
  errors as joseErrors,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from "jose";

/** `grant_type` du point de jeton (RFC 7523). */
export const JWT_BEARER_GRANT_TYPE = "urn:ietf:params:oauth:grant-type:jwt-bearer";

/** Profil annoncé dans `authorization_grant_profiles_supported` (draft §7.2). */
export const ID_JAG_GRANT_PROFILE = "urn:ietf:params:oauth:grant-profile:id-jag";

/** `typ` exigé dans l'en-tête de l'assertion (draft §3.1, RFC 8725 §3.11). */
export const ID_JAG_TYP = "oauth-id-jag+jwt";

/** Identifiant de l'extension MCP correspondante. */
export const ENTERPRISE_MANAGED_AUTH_EXTENSION = "io.modelcontextprotocol/enterprise-managed-authorization";

/**
 * Algorithmes acceptés. RS256 est obligatoire, ES256 recommandé (draft §3) ;
 * les autres asymétriques usuels sont tolérés. Jamais `none` ni HMAC : la clé
 * partagée d'un HS256 serait… la clé publique de l'émetteur.
 */
const ALGORITHMS = ["RS256", "ES256", "PS256", "ES384", "RS384", "EdDSA"];

/** Tolérance d'horloge, en secondes. */
const CLOCK_TOLERANCE_S = 60;

/**
 * Durée de vie maximale d'une assertion. Un ID-JAG est fait pour être échangé
 * tout de suite (cinq minutes dans les exemples) ; une assertion valable des
 * jours ressemble plus à un jeton qu'à une preuve, et on la refuse.
 */
const MAX_ASSERTION_LIFETIME_S = 24 * 60 * 60;

export type IdJagErrorCode = "invalid_request" | "invalid_grant" | "invalid_client" | "access_denied";

/** Erreur au format OAuth (RFC 6749 §5.2), avec le code que renverra le point de jeton. */
export class IdJagError extends Error {
  readonly code: IdJagErrorCode;
  readonly description: string;

  constructor(code: IdJagErrorCode, description: string) {
    super(description);
    this.name = "IdJagError";
    this.code = code;
    this.description = description;
  }
}

/** Un émetteur auquel Joutes fait confiance, tel que l'admin l'a déclaré. */
export type TrustedIssuer = {
  /** L'identifiant d'émetteur exact, ex. `https://identity.anthropic.com/issuers/…`. */
  issuer: string;
  /** Si présent, la clé publique se lit là plutôt que par découverte. */
  jwksUri?: string | null;
  /** Si présents, seuls ces `client_id` peuvent présenter une assertion de cet émetteur. */
  allowedClientIds?: string[] | null;
  /** Si présents, seules les adresses de ces domaines sont acceptées. */
  emailDomains?: string[] | null;
  /** Si présent, l'assertion doit porter ce locataire (`aud_tenant` ou `tenant`). */
  tenant?: string | null;
};

/** Ce que l'assertion affirme, une fois vérifiée. */
export type IdJagClaims = {
  issuer: string;
  subject: string;
  email: string;
  clientId: string;
  /** Portées demandées par l'assertion (vide = aucune précisée). */
  scopes: string[];
  /** Ressources nommées par l'assertion (vide = aucune précisée). */
  resources: string[];
  jti?: string;
  expiresAt: number;
  name?: string;
};

export type VerifyIdJagOptions = {
  /** L'identifiant d'émetteur de Joutes, que `aud` doit nommer. */
  audience: string;
  /** Retrouve la confiance accordée à un émetteur ; `null` = inconnu. */
  findTrustedIssuer: (issuer: string) => Promise<TrustedIssuer | null>;
  /** Donne de quoi vérifier la signature d'un émetteur de confiance. */
  keyFor: (trusted: TrustedIssuer) => Promise<JWTVerifyGetKey>;
  /** Le `client_id` passé dans la requête, s'il y en a un. */
  requestClientId?: string | null;
  /** Instant de référence (tests). */
  currentDate?: Date;
};

function asStringList(value: unknown): string[] {
  if (typeof value === "string") return value.split(" ").filter(Boolean);
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string" && v.length > 0);
  return [];
}

function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf("@") + 1).toLowerCase();
}

/**
 * Vérifie une assertion ID-JAG et rend ce qu'elle affirme.
 *
 * L'ordre compte : l'émetteur est lu **avant** toute vérification (sans s'y
 * fier), pour choisir la clé ; mais rien de ce qui est lu là n'est utilisé
 * avant que la signature ait tenu.
 */
export async function verifyIdJag(assertion: string, options: VerifyIdJagOptions): Promise<IdJagClaims> {
  let unverified: JWTPayload;
  try {
    unverified = decodeJwt(assertion);
  } catch {
    throw new IdJagError("invalid_grant", "L'assertion n'est pas un JWT lisible.");
  }

  const issuer = typeof unverified.iss === "string" ? unverified.iss : "";
  if (!issuer) {
    throw new IdJagError("invalid_grant", "L'assertion n'a pas d'émetteur (iss).");
  }

  // draft §4.4.1 : un émetteur inconnu est refusé en invalid_grant.
  const trusted = await options.findTrustedIssuer(issuer);
  if (!trusted) {
    throw new IdJagError("invalid_grant", "Cet émetteur n'est pas reconnu par Joutes.");
  }

  let payload: JWTPayload;
  try {
    const verified = await jwtVerify(assertion, await options.keyFor(trusted), {
      issuer: trusted.issuer,
      typ: ID_JAG_TYP,
      algorithms: ALGORITHMS,
      clockTolerance: CLOCK_TOLERANCE_S,
      requiredClaims: ["sub", "aud", "exp", "iat", "client_id"],
      currentDate: options.currentDate,
    });
    payload = verified.payload;
  } catch (error) {
    if (error instanceof IdJagError) throw error;
    if (error instanceof joseErrors.JWTExpired) {
      throw new IdJagError("invalid_grant", "L'assertion a expiré.");
    }
    if (error instanceof joseErrors.JWTClaimValidationFailed) {
      throw new IdJagError("invalid_grant", `Assertion refusée (${error.claim}).`);
    }
    throw new IdJagError("invalid_grant", "La signature de l'assertion ne se vérifie pas.");
  }

  // draft §4.4.1 : `aud` nomme l'émetteur de ce serveur d'autorisation, et un
  // tableau n'en contient qu'un.
  const audiences = asStringList(payload.aud);
  if (audiences.length !== 1 || audiences[0] !== options.audience) {
    throw new IdJagError("invalid_grant", "L'assertion n'est pas destinée à Joutes (aud).");
  }

  const now = Math.floor((options.currentDate ?? new Date()).getTime() / 1000);
  const iat = Number(payload.iat);
  const exp = Number(payload.exp);
  if (iat > now + CLOCK_TOLERANCE_S) {
    throw new IdJagError("invalid_grant", "L'assertion est datée du futur (iat).");
  }
  if (exp - iat > MAX_ASSERTION_LIFETIME_S) {
    throw new IdJagError("invalid_grant", "L'assertion vit trop longtemps pour être une preuve d'identité.");
  }

  const subject = String(payload.sub ?? "");
  if (!subject) {
    throw new IdJagError("invalid_grant", "L'assertion ne nomme personne (sub).");
  }

  const clientId = typeof payload.client_id === "string" ? payload.client_id : "";
  if (!clientId) {
    throw new IdJagError("invalid_grant", "L'assertion ne nomme pas de client (client_id).");
  }
  // draft §4.4.1 : le client qui présente l'assertion est celui qu'elle nomme.
  if (options.requestClientId && options.requestClientId !== clientId) {
    throw new IdJagError("invalid_grant", "Le client de la requête n'est pas celui de l'assertion.");
  }
  if (trusted.allowedClientIds?.length && !trusted.allowedClientIds.includes(clientId)) {
    throw new IdJagError("invalid_client", "Ce client n'est pas autorisé pour cet émetteur.");
  }

  if (trusted.tenant) {
    const tenant = typeof payload.aud_tenant === "string" ? payload.aud_tenant : payload.tenant;
    if (tenant !== trusted.tenant) {
      throw new IdJagError("invalid_grant", "L'assertion ne vise pas le locataire attendu.");
    }
  }

  // Joutes retrouve ses comptes par adresse : sans adresse, personne à connecter.
  const email = typeof payload.email === "string" ? payload.email.trim().toLowerCase() : "";
  if (!email || !email.includes("@")) {
    throw new IdJagError("access_denied", "L'assertion ne porte pas d'adresse e-mail.");
  }
  if (payload.email_verified === false) {
    throw new IdJagError("access_denied", "L'adresse e-mail de l'assertion n'est pas vérifiée.");
  }
  if (trusted.emailDomains?.length && !trusted.emailDomains.map((d) => d.toLowerCase()).includes(emailDomain(email))) {
    throw new IdJagError("access_denied", "Le domaine de cette adresse n'est pas autorisé pour cet émetteur.");
  }

  return {
    issuer: trusted.issuer,
    subject,
    email,
    clientId,
    scopes: asStringList(payload.scope),
    resources: asStringList(payload.resource),
    jti: typeof payload.jti === "string" ? payload.jti : undefined,
    expiresAt: exp,
    name: typeof payload.name === "string" ? payload.name : undefined,
  };
}

/**
 * Où lire les métadonnées d'un émetteur (draft §7.1) : RFC 8414 §3 d'abord
 * (`/.well-known/oauth-authorization-server` inséré avant le chemin), puis la
 * découverte OpenID (`/.well-known/openid-configuration` ajouté au bout).
 */
export function issuerMetadataUrls(issuer: string): string[] {
  const url = new URL(issuer);
  const path = url.pathname === "/" ? "" : url.pathname.replace(/\/$/, "");
  return [
    `${url.origin}/.well-known/oauth-authorization-server${path}`,
    `${url.origin}${path}/.well-known/openid-configuration`,
    `${url.origin}/.well-known/openid-configuration${path}`,
  ];
}

/** Clés d'un émetteur, gardées par instance : jose les met en cache et les renouvelle. */
const jwksCache = new Map<string, JWTVerifyGetKey>();

/**
 * La clé publique d'un émetteur de confiance : `jwksUri` s'il est déclaré,
 * sinon découverte. Les métadonnées doivent annoncer exactement l'émetteur
 * qui a servi à les chercher (draft §9.5), sans quoi un émetteur pourrait
 * prêter les clés d'un autre.
 */
export async function remoteKeyFor(trusted: TrustedIssuer, fetchImpl: typeof fetch = fetch): Promise<JWTVerifyGetKey> {
  const cached = jwksCache.get(trusted.issuer);
  if (cached) return cached;

  let jwksUri = trusted.jwksUri ?? null;
  if (!jwksUri) {
    for (const metadataUrl of issuerMetadataUrls(trusted.issuer)) {
      try {
        const response = await fetchImpl(metadataUrl, { headers: { Accept: "application/json" } });
        if (!response.ok) continue;
        const metadata = (await response.json()) as { issuer?: string; jwks_uri?: string };
        if (metadata.issuer !== trusted.issuer || typeof metadata.jwks_uri !== "string") continue;
        jwksUri = metadata.jwks_uri;
        break;
      } catch {
        // Adresse suivante.
      }
    }
  }
  if (!jwksUri) {
    throw new IdJagError("invalid_grant", "Les clés de cet émetteur sont introuvables.");
  }

  const keys = createRemoteJWKSet(new URL(jwksUri));
  jwksCache.set(trusted.issuer, keys);
  return keys;
}
