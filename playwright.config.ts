import { defineConfig } from "@playwright/test";
import { E2E_BASE_URL, E2E_MONGODB_URI, E2E_PORT } from "./e2e/env";

/**
 * Tests de bout en bout : le vrai site construit, une vraie base Mongo, un vrai
 * navigateur. Lancer `npm run build` avant `npm run e2e` (voir le README).
 *
 * Aucun service extérieur n'est appelé : les codes de connexion se lisent dans
 * la base, et les clés ci-dessous sont factices.
 */
export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  timeout: 45_000,
  // Chaque fichier crée ses propres données : ils tournent côte à côte.
  fullyParallel: false,
  workers: 3,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: E2E_BASE_URL,
    locale: "fr-FR",
    trace: "on-first-retry",
    launchOptions: process.env.E2E_CHROMIUM ? { executablePath: process.env.E2E_CHROMIUM } : {},
  },
  webServer: {
    command: `npx next start -p ${E2E_PORT}`,
    url: `${E2E_BASE_URL}/api/auth/ok`,
    timeout: 60_000,
    reuseExistingServer: false,
    env: {
      MONGODB_URI: E2E_MONGODB_URI,
      BETTER_AUTH_URL: E2E_BASE_URL,
      BETTER_AUTH_SECRET: "secret-des-tests-de-bout-en-bout-sans-valeur",
      // « CONSOLE » : le code de connexion est écrit dans le journal, aucun e-mail ne part.
      RESEND_API_KEY: "CONSOLE",
      APP_REVIEW_EMAIL: "",
      APP_REVIEW_OTP: "",
      ADMIN_EMAILS: "admin@e2e.test",
      ALERTS_DISCORD_WEBHOOK: "",
      MEILISEARCH_ENDPOINT: "http://127.0.0.1:9",
      MEILISEARCH_API_KEY: "e2e",
      DISCORD_CLIENT_ID: "e2e",
      DISCORD_CLIENT_SECRET: "e2e",
      CRON_SECRET: "e2e-cron",
    },
  },
});
