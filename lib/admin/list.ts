/** Les adresses d'une liste séparée par des virgules, comparées sans la casse. */
export function parseAdminEmails(list: string | undefined): string[] {
  return (list ?? "")
    .split(",")
    .map((email) => email.trim().toLowerCase())
    .filter(Boolean);
}

export function isListedAdmin(email: string | null | undefined, list: string | undefined): boolean {
  return Boolean(email) && parseAdminEmails(list).includes(email!.toLowerCase());
}

/**
 * Une session d'administrateur peut-elle ouvrir l'administration ?
 *
 * Un code reçu par e-mail ou un compte Discord ne suffisent plus dès que la
 * seconde preuve est exigée (`ADMIN_PASSKEY_REQUIRED=1`) **et** que le compte a
 * une clé de connexion. Sans clé enregistrée, la porte reste ouverte : exiger
 * une clé que personne n'a encore mettrait tout le monde dehors.
 */
export function needsPasskey(input: { required: boolean; signedInWithPasskey: boolean; hasPasskey: boolean }): boolean {
  return input.required && !input.signedInWithPasskey && input.hasPasskey;
}
