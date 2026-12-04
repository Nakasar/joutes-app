/**
 * Le grant « jwt-bearer » avec une assertion ID-JAG, au point de jeton de
 * better-auth (`POST /api/auth/oauth2/token`).
 *
 * better-auth 1.7 ne connaît pas ce grant. Plutôt qu'un point de jeton à part
 * (que Claude ne chercherait pas : il prend `token_endpoint` dans les
 * métadonnées), un crochet « avant » intercepte la requête quand
 * `grant_type` vaut `urn:ietf:params:oauth:grant-type:jwt-bearer` et y répond
 * lui-même ; tout autre grant continue vers better-auth sans être touché.
 *
 * Le jeton rendu est exactement celui que better-auth émet après un
 * consentement (JWT `at+jwt` signé par la clé du greffon `jwt`, même `iss`,
 * même `aud`) : le serveur MCP le vérifie sans savoir d'où il vient.
 *
 * Écarts assumés avec le brouillon IETF :
 * - le client n'est pas authentifié (draft §4.4 le recommande). Claude se
 *   présente en client public, comme avec un Client ID Metadata Document ;
 *   l'assertion est signée par un émetteur de confiance, liée à l'audience de
 *   Joutes et de courte durée, et `allowedClientIds` restreint au besoin qui
 *   peut la présenter ;
 * - pas de jeton de rafraîchissement (draft §4.4.4 : SHOULD NOT) : Claude
 *   redemande une assertion quand le jeton expire.
 */

import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { signJWT } from "better-auth/plugins";
import { generateRandomString } from "better-auth/crypto";
import {
  IdJagError,
  JWT_BEARER_GRANT_TYPE,
  remoteKeyFor,
  verifyIdJag,
  type IdJagClaims,
} from "@/lib/oauth/id-jag";
import { findTrustedIssuer, type TrustedIssuerDocument } from "@/lib/oauth/trusted-issuers";
import { ensureUserTag } from "@/lib/db/users";

/** Le compte lié porte ce fournisseur, et `<émetteur>#<sub>` comme identifiant. */
export const ID_JAG_PROVIDER_ID = "id-jag";

/** Portées qu'un jeton obtenu par assertion peut porter : celles du consentement, moins `offline_access`. */
const GRANTABLE_SCOPES = ["openid", "profile", "email"];

/** Durée du jeton d'accès. Courte : l'assertion se renouvelle sans l'utilisateur. */
const ACCESS_TOKEN_TTL_S = 60 * 60;

/** Le type de jeton d'accès de better-auth (RFC 9068). */
const ACCESS_TOKEN_TYP = "at+jwt";

export type IdJagGrantOptions = {
  /** L'unique ressource protégée (le serveur MCP), audience du jeton rendu. */
  resource: string;
};

function oauthError(code: IdJagError["code"], description: string): APIError {
  const status = code === "invalid_client" ? "UNAUTHORIZED" : code === "access_denied" ? "FORBIDDEN" : "BAD_REQUEST";
  return new APIError(status, { error: code, error_description: description });
}

/** Lit un paramètre de formulaire, qui peut arriver répété. */
function param(body: Record<string, unknown>, name: string): string[] {
  const value = body[name];
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === "string");
  return [];
}

/** Portées accordées : celles demandées (requête, sinon assertion) que Joutes sait donner. */
export function grantedScopes(requested: string[]): string[] {
  if (requested.length === 0) return GRANTABLE_SCOPES;
  return GRANTABLE_SCOPES.filter((scope) => requested.includes(scope));
}

export function idJagGrant(options: IdJagGrantOptions): BetterAuthPlugin {
  return {
    id: "id-jag-grant",
    hooks: {
      before: [
        {
          matcher: (ctx) =>
            ctx.path === "/oauth2/token" &&
            typeof ctx.body === "object" &&
            ctx.body !== null &&
            (ctx.body as Record<string, unknown>).grant_type === JWT_BEARER_GRANT_TYPE,
          handler: createAuthMiddleware(async (ctx) => {
            const body = (ctx.body ?? {}) as Record<string, unknown>;
            ctx.setHeader("Cache-Control", "no-store");
            ctx.setHeader("Pragma", "no-cache");

            const [assertion, ...extra] = param(body, "assertion");
            if (!assertion || extra.length > 0) {
              throw oauthError("invalid_request", "Une et une seule assertion est attendue.");
            }

            const jwtOptions = ctx.context.options.plugins?.find((plugin) => plugin.id === "jwt")?.options as
              | { jwt?: { issuer?: string } }
              | undefined;
            const issuer = jwtOptions?.jwt?.issuer ?? ctx.context.baseURL;

            let trusted: TrustedIssuerDocument | null = null;
            let claims: IdJagClaims;
            try {
              claims = await verifyIdJag(assertion, {
                audience: issuer,
                findTrustedIssuer: async (iss) => (trusted = await findTrustedIssuer(iss)),
                keyFor: (t) => remoteKeyFor(t),
                requestClientId: param(body, "client_id")[0] ?? null,
              });
            } catch (error) {
              if (error instanceof IdJagError) {
                ctx.context.logger.info(`[id-jag] assertion refusée : ${error.description}`);
                throw oauthError(error.code, error.description);
              }
              throw error;
            }
            const trust = trusted as TrustedIssuerDocument | null;
            if (!trust) throw oauthError("invalid_grant", "Cet émetteur n'est pas reconnu par Joutes.");

            // La ressource : celle du MCP, qu'elle soit nommée ou non (draft §4.4.1).
            const resources = [...param(body, "resource"), ...claims.resources];
            if (resources.some((resource) => resource !== options.resource)) {
              throw oauthError("invalid_grant", "Cette ressource n'est pas servie par Joutes.");
            }

            const requestedScope = param(body, "scope")[0];
            const scopes = grantedScopes(requestedScope ? requestedScope.split(" ").filter(Boolean) : claims.scopes);
            if (scopes.length === 0) {
              throw oauthError("invalid_grant", "Aucune des portées demandées ne peut être accordée.");
            }

            const user = await resolveUser(ctx.context.internalAdapter, claims, trust);
            if (!user) {
              throw oauthError("access_denied", "Aucun compte Joutes n'existe pour cette adresse.");
            }
            await ensureUserTag(user.id).catch((error: unknown) => {
              console.error("Erreur lors de l'attribution du tag du compte:", error);
            });

            const iat = Math.floor(Date.now() / 1000);
            const exp = iat + ACCESS_TOKEN_TTL_S;
            const accessToken = await signJWT(ctx, {
              options: jwtOptions as Parameters<typeof signJWT>[1]["options"],
              header: { typ: ACCESS_TOKEN_TYP },
              payload: {
                sub: user.id,
                aud: options.resource,
                client_id: claims.clientId,
                azp: claims.clientId,
                scope: scopes.join(" "),
                iss: issuer,
                iat,
                exp,
                jti: generateRandomString(32),
              },
            });

            console.log(`[id-jag] jeton émis pour ${user.id} (client ${claims.clientId}, émetteur ${claims.issuer})`);

            return ctx.json({
              access_token: accessToken,
              token_type: "Bearer",
              expires_in: ACCESS_TOKEN_TTL_S,
              scope: scopes.join(" "),
            });
          }),
        },
      ],
    },
  };
}

type InternalAdapter = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]["context"]["internalAdapter"];

/**
 * Le compte Joutes de la personne : d'abord par le lien déjà posé
 * (`émetteur#sub`, l'identifiant stable), sinon par adresse e-mail — puis le
 * lien est posé pour la suite. Une adresse inconnue crée le compte si
 * l'émetteur le permet (l'adresse a été vérifiée par l'émetteur, comme l'aurait
 * fait un code de connexion).
 */
async function resolveUser(adapter: InternalAdapter, claims: IdJagClaims, trust: TrustedIssuerDocument) {
  const key = { providerId: ID_JAG_PROVIDER_ID, accountId: `${claims.issuer}#${claims.subject}` };
  const owner = await adapter.findAccountOwnerByKey(key);
  if (owner?.kind === "owned") return owner.user;

  let user = (await adapter.findUserByEmail(claims.email))?.user ?? null;
  if (!user && trust.createUsers) {
    user = await adapter.createUser({
      email: claims.email,
      name: claims.name ?? claims.email.slice(0, claims.email.indexOf("@")),
      emailVerified: true,
    }, { method: "id-jag" });
  }
  if (!user) return null;

  if (owner?.kind === "orphaned") {
    await adapter.updateAccount(owner.account.id, { userId: user.id });
  } else {
    await adapter.linkAccount({ ...key, userId: user.id });
  }
  return user;
}
