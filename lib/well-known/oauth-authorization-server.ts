import "server-only";

import { auth } from "@/lib/auth";
import { buildAgentAuth } from "@/lib/well-known/auth-md";
import { ID_JAG_GRANT_PROFILE, JWT_BEARER_GRANT_TYPE } from "@/lib/oauth/id-jag";

/**
 * Les métadonnées du serveur d'autorisation (RFC 8414), augmentées du bloc
 * `agent_auth` qui dit à un agent par où commencer.
 *
 * Quatre routes servent ce document, parce que le client cherche le
 * `.well-known` là où son émetteur le lui indique : la racine, le suffixe
 * d'émetteur, `/.well-known/oauth-authorization-server/api/auth` (l'insertion
 * de chemin de la RFC 8414) et `/api/auth/.well-known/oauth-authorization-server`
 * (la forme préfixée par l'émetteur).
 *
 * Cette dernière servait les métadonnées brutes de better-auth, sans
 * `agent_auth` — et c'est précisément celle que lit un client parti des
 * métadonnées de la ressource, qui annoncent `https://…/api/auth` comme
 * serveur d'autorisation. Le bloc existait donc partout sauf à l'adresse où on
 * allait le chercher. Les quatre partagent ce handler : quatre copies
 * finiraient par ne plus dire la même chose, et c'est exactement ce qui était
 * arrivé.
 */
export async function authorizationServerMetadata(request: Request): Promise<Response> {
  const metadata = await auth.api.getOAuthServerConfig({ request, asResponse: false });

  const document = {
    ...withIdJagGrant(metadata),
    agent_auth: buildAgentAuth(metadata, new URL(request.url).origin),
  };

  return new Response(JSON.stringify(document), {
    headers: {
      "Content-Type": "application/json",
      "Cache-Control":
        "public, max-age=15, stale-while-revalidate=15, stale-if-error=86400",
    },
  });
}

/**
 * Annonce le grant ID-JAG (« auto-connect » des organisations Claude, voir
 * lib/oauth/id-jag-grant.ts), que better-auth ignore : Claude n'offre
 * l'auto-connect que si `grant_types_supported` contient `jwt-bearer`, et le
 * brouillon IETF (§7.2) demande en plus le profil dans
 * `authorization_grant_profiles_supported`.
 */
export function withIdJagGrant<
  T extends { grant_types_supported?: string[]; authorization_grant_profiles_supported?: string[] },
>(metadata: T): T & { grant_types_supported: string[]; authorization_grant_profiles_supported: string[] } {
  const append = (list: string[], value: string) => (list.includes(value) ? list : [...list, value]);
  return {
    ...metadata,
    grant_types_supported: append(metadata.grant_types_supported ?? ["authorization_code"], JWT_BEARER_GRANT_TYPE),
    authorization_grant_profiles_supported: append(metadata.authorization_grant_profiles_supported ?? [], ID_JAG_GRANT_PROFILE),
  };
}
