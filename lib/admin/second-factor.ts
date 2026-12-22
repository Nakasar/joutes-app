import "server-only";

import { ObjectId } from "mongodb";
import { isAdmin } from "@/lib/config/admins";
import db from "@/lib/mongodb";
import { needsPasskey } from "./list";

type AdminSession = {
  user: { id: string; email?: string | null };
  session: { withPasskey?: boolean | null };
};

/** Il manque à cette session d'administrateur la preuve par clé de connexion. */
export async function lacksPasskey({ user, session }: AdminSession): Promise<boolean> {
  const required = process.env.ADMIN_PASSKEY_REQUIRED === "1";
  if (!required || session.withPasskey) return false;
  const id = ObjectId.isValid(user.id) ? { $in: [user.id, new ObjectId(user.id)] } : user.id;
  const hasPasskey = (await db.collection("passkey").countDocuments({ userId: id }, { limit: 1 })) > 0;
  return needsPasskey({ required, signedInWithPasskey: false, hasPasskey });
}

/** Session d'administrateur, seconde preuve comprise. */
export async function isAdminSession(session: AdminSession | null | undefined): Promise<boolean> {
  return Boolean(session?.user) && isAdmin(session!.user.email) && !(await lacksPasskey(session!));
}

/**
 * Une clé API ou un assistant connecté ouvre les outils d'administration de
 * `/mcp` sans repasser par une session : un administrateur ne les crée donc
 * qu'une fois entré avec sa clé.
 */
export async function mustUsePasskeyFirst(session: AdminSession | null | undefined): Promise<boolean> {
  return Boolean(session?.user) && isAdmin(session!.user.email) && (await lacksPasskey(session!));
}
