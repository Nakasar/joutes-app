import { redirect } from "next/navigation";

/**
 * L'ancienne adresse des tournois d'un jeu. Les tournois s'organisent depuis
 * /tournaments (le jeu se choisit à la création) : on y renvoie les liens déjà
 * partagés plutôt que de laisser une page introuvable.
 */
export default function GameTournamentsPage() {
  redirect("/tournaments");
}
