import "server-only";

import { isListedAdmin } from "@/lib/admin/list";

/**
 * L'adresse de ce compte est-elle celle d'un administrateur ?
 *
 * La liste vient de `ADMIN_EMAILS` (adresses séparées par des virgules) et ne
 * s'écrit pas dans le code, qui est public. `server-only` : elle ne doit pas
 * non plus partir dans le paquet du navigateur, où l'en-tête lit
 * `session.user.isAdmin` à la place.
 */
export function isAdmin(email: string | null | undefined): boolean {
  return isListedAdmin(email, process.env.ADMIN_EMAILS);
}
