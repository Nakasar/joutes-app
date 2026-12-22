/**
 * Quand une panne mérite qu'on dérange quelqu'un. Sans base ni réseau, pour se
 * tester (`policy.test.ts`).
 */

/** Une même panne se compte sur une heure. */
export const WINDOW_MS = 60 * 60 * 1000;
/** Une fois signalée, elle se tait six heures. */
export const QUIET_MS = 6 * 60 * 60 * 1000;
/** Une page qui échoue une fois peut être un accident : on attend la cinquième. */
export const PAGE_ERROR_THRESHOLD = 5;

/** Les interruptions normales de Next (redirection, 404, prérendu) et les visiteurs partis. */
export function isExpectedError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { name, message, digest } = error as { name?: unknown; message?: unknown; digest?: unknown };
  if (typeof digest === "string" && /^(NEXT_|DYNAMIC_SERVER_USAGE|BAILOUT_TO_CLIENT)/.test(digest)) return true;
  if (name === "AbortError" || name === "ResponseAborted") return true;
  // L'écran « utilisez votre clé » remplace la page : rien n'est en panne.
  if (name === "AdminPasskeyRequired") return true;
  // Un visiteur refusé n'est pas une panne : un robot sur `/admin` déclencherait tout.
  if (name === "AccessDenied") return true;
  // Un onglet resté ouvert pendant un déploiement rappelle une action disparue.
  return typeof message === "string" && /^(aborted|Failed to find Server Action)/.test(message);
}

/** Le message sans donnée personnelle : adresses, identifiants et jetons retirés. */
export function scrub(message: string, max = 300): string {
  const clean = message
    .replace(/\b(mongodb(\+srv)?|https?):\/\/[^\s"')]+/g, (url) => url.replace(/(\/\/)[^/@\s]*@/, "$1").split("?")[0])
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "<adresse>")
    .replace(/\b[a-f0-9]{24,}\b/gi, "<id>")
    .replace(/\b[A-Za-z0-9_-]{40,}\b/g, "<jeton>")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

/** Ce qui réunit deux occurrences de la même panne : les nombres ne comptent pas. */
export function incidentKey(kind: "cron" | "page", where: string, message: string): string {
  // Une tâche planifiée est une seule panne, quel que soit le détail.
  if (kind === "cron") return `cron:${where}`;
  return `page:${where}:${scrub(message, 160).replace(/\d+/g, "#")}`;
}

export type Incident = { count: number; notifiedAt?: Date | null };

export function shouldNotify(incident: Incident, threshold: number, now: Date): boolean {
  if (incident.count < threshold) return false;
  return !incident.notifiedAt || now.getTime() - incident.notifiedAt.getTime() >= QUIET_MS;
}
