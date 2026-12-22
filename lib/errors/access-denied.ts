/**
 * Un refus d'accès, pas une panne : les alertes l'ignorent (`lib/alerts/policy.ts`),
 * sans quoi un robot qui ouvre `/admin` préviendrait l'administration.
 */
export class AccessDenied extends Error {
  constructor(message = "Accès non autorisé") {
    super(message);
    this.name = "AccessDenied";
  }
}
