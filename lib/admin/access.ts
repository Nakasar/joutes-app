import { ObjectId } from "mongodb";
import db from "@/lib/mongodb";
import { isAdmin } from "@/lib/config/admins";

/**
 * Vrai si ce compte est administrateur, par la même règle que la porte de
 * `/admin` (`requireAdmin`) : son adresse figure dans `lib/config/admins.ts`.
 *
 * `requireAdmin` lit la session du navigateur ; le serveur MCP, lui, ne connaît
 * que l'identifiant porté par le jeton (OAuth ou clé `jts_`). D'où cette
 * lecture du compte, qui ne rapporte que l'adresse et ne la renvoie jamais.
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
