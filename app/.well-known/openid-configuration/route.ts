import { oauthProviderOpenIdConfigMetadata } from "@better-auth/oauth-provider";
import { auth } from "../../../lib/auth";
import { withIdJagGrant } from "@/lib/well-known/oauth-authorization-server";

const openIdConfiguration = oauthProviderOpenIdConfigMetadata(auth);

/**
 * La découverte OpenID de better-auth, avec le grant ID-JAG en plus : un
 * client qui ne lit que ce document doit y trouver la même chose que dans
 * `/.well-known/oauth-authorization-server`.
 */
export async function GET(request: Request): Promise<Response> {
  const response = await openIdConfiguration(request);
  if (!response.ok) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(JSON.stringify(withIdJagGrant(await response.json())), { status: response.status, headers });
}
