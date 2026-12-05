/**
 * Les émetteurs d'assertions ID-JAG auxquels Joutes fait confiance.
 *
 * Une organisation Claude qui active l'« auto-connect » en mode « émis par
 * Claude » obtient une adresse d'émetteur qui lui est propre
 * (`https://identity.anthropic.com/issuers/<id>`). Faire confiance à cet
 * émetteur, c'est croire Claude quand il dit qu'un membre de cette
 * organisation porte telle adresse : Joutes le connecte alors au compte de
 * cette adresse. La liste est donc courte et tenue à la main
 * (`npm run oauth:issuers`), jamais remplie par un client.
 */

import type { Collection } from "mongodb";
import db from "@/lib/mongodb";
import type { TrustedIssuer } from "@/lib/oauth/id-jag";

export const TRUSTED_ISSUERS_COLLECTION = "oauthTrustedIssuers";

export type TrustedIssuerDocument = TrustedIssuer & {
  /** Pour qui on l'a ajouté (« Organisation Claude de … »). */
  label: string;
  /** Un émetteur désactivé est refusé comme un inconnu, sans perdre sa configuration. */
  enabled: boolean;
  /**
   * Créer le compte Joutes d'une adresse inconnue. Sinon, seuls les membres qui
   * ont déjà un compte à cette adresse sont connectés.
   */
  createUsers: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export function trustedIssuers(): Collection<TrustedIssuerDocument> {
  return db.collection<TrustedIssuerDocument>(TRUSTED_ISSUERS_COLLECTION);
}

/** L'émetteur, s'il est déclaré et actif. La comparaison est exacte (draft §4.4.1). */
export async function findTrustedIssuer(issuer: string): Promise<TrustedIssuerDocument | null> {
  return trustedIssuers().findOne({ issuer, enabled: true });
}
