import 'server-only';

import { isAdminSession } from '@/lib/admin/second-factor.ts';
import { isAdmin } from '@/lib/config/admins.ts';

/**
 * La lecture d'une liste de deck par l'IA passe par un modèle facturé à
 * l'appel : elle reste réservée aux administrateurs. `admins` est la liste de
 * référence du projet ; `ADMIN_EMAIL` est conservé pour les déploiements qui
 * ne s'appuyaient que sur cette variable.
 *
 * Vit hors de l'action serveur du vérificateur : un fichier `'use server'`
 * n'exporte que des fonctions asynchrones, et la route qui émet le jeton de
 * dépôt doit appliquer exactement la même règle.
 */
export async function canAnalyzeDeckListImages(session: Parameters<typeof isAdminSession>[0]): Promise<boolean> {
  const email = session?.user?.email;
  if (!email) return false;
  if (isAdmin(email)) return isAdminSession(session);

  const adminEmail = process.env.ADMIN_EMAIL;

  return !!adminEmail && email.toLowerCase() === adminEmail.toLowerCase();
}
