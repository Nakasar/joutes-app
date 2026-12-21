export const E2E_PORT = Number(process.env.E2E_PORT ?? 3100);
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;
export const E2E_MONGODB_URI = process.env.E2E_MONGODB_URI ?? "mongodb://127.0.0.1:27017/joutes-e2e";

/**
 * La mise en place efface la base : elle refuse toute adresse qui n'est pas
 * locale ou dont le nom ne dit pas qu'elle sert aux tests.
 */
export function assertDisposableDatabase(uri: string): void {
  const { hostname, pathname } = new URL(uri);
  if (!["127.0.0.1", "localhost"].includes(hostname) || !pathname.endsWith("-e2e")) {
    throw new Error("Les tests de bout en bout n'acceptent qu'une base locale dont le nom finit par « -e2e ».");
  }
}
