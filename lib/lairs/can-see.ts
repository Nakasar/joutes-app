import { isAdmin } from "@/lib/config/admins";
import type { Lair } from "@/lib/types/Lair";
import type { User } from "@/lib/types/User";

/** Un lieu privé se montre à qui le suit, à son équipe et à l'administration. */
export function canSeeLair(lair: Pick<Lair, "id" | "isPrivate" | "owners">, user: Pick<User, "id" | "lairs" | "email"> | null): boolean {
  if (!lair.isPrivate) return true;
  if (!user) return false;
  return (user.lairs ?? []).includes(lair.id) || lair.owners.includes(user.id) || isAdmin(user.email);
}
