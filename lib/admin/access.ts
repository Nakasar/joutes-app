import { ObjectId } from "mongodb";
import db from "@/lib/mongodb";
import { isAdmin } from "@/lib/config/admins";

/**
 * Vrai si ce compte est administrateur, par la même règle que la porte de
 * `/admin` (`requireAdmin`) : son adresse figure dans `ADMIN_EMAILS`.
 *
 * `requireAdmin` lit la session du navigateur ; le serveur MCP, lui, ne connaît
 * que l'identifiant porté par le jeton (OAuth ou clé `jts_`). D'où cette
 * lecture du compte, qui ne rapporte que l'adresse et ne la renvoie jamais. La
 * clé de connexion exigée sur `/admin` se vérifie avant : à la création de la
 * clé API ou de l'autorisation (`mustUsePasskeyFirst`).
 */
export async function isAdminUserId(userId: string | undefined): Promise<boolean> {
  if (!userId || !ObjectId.isValid(userId)) {
    return false;
  }

  const user = await db
    .collection<{ email?: string }>("user")
    .findOne({ _id: ObjectId.createFromHexString(userId) }, { projection: { email: 1 } });

  return isAdmin(user?.email);
}

/**
 * Le compte derrière un jeton : un jeton signé vaut encore une heure après la
 * suppression du compte, et la signature seule ne le dit pas.
 */
export async function readTokenAccount(userId: string): Promise<{ exists: boolean; admin: boolean }> {
  if (!ObjectId.isValid(userId)) return { exists: false, admin: false };
  const user = await db
    .collection<{ email?: string; deletedAt?: Date }>("user")
    .findOne({ _id: new ObjectId(userId) }, { projection: { email: 1, deletedAt: 1 } });
  return { exists: Boolean(user && !user.deletedAt), admin: isAdmin(user?.email) };
}
