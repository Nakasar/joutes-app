import type { McpServer } from "@modelcontextprotocol/server";
import { registerAdminCatalogTools } from "./tools-admin-catalog";
import { registerAdminModerationTools } from "./tools-admin-moderation";
import { registerAdminCommunityTools } from "./tools-admin-community";
import { registerAdminDailyQuizTools } from "./tools-admin-daily-quiz";

/**
 * Les outils d'administration (`admin_*`, accès `admin` dans `TOOL_POLICIES`).
 *
 * Ils ne s'enregistrent que sur le serveur que `route.ts` sert à un
 * administrateur : pour tout autre compte, ils n'existent pas.
 */
export function registerAdminTools(server: McpServer) {
    registerAdminCatalogTools(server);
    registerAdminModerationTools(server);
    registerAdminCommunityTools(server);
    registerAdminDailyQuizTools(server);
}
