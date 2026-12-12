import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";

import { deleteReportedContentAs, ignoreReportedContentAs, restoreIgnoredReportsAs } from "@/lib/admin/reports";
import { getPendingReportGroups } from "@/lib/db/reports";
import { countLairsNeedingAttention, getLairsNeedingAttention } from "@/lib/db/lairs";
import { listContributions } from "@/lib/db/contributions";
import { countPendingResources, listPendingResources } from "@/lib/db/library-resources";
import { getAdminUserSummaries } from "@/lib/db/users";
import {
  CONTRIBUTION_KIND_LABELS,
  CONTRIBUTION_KINDS,
  decodeContributionCursor,
  encodeContributionCursor,
  type Contribution,
} from "@/lib/contributions/feed";
import { REPORTABLE_CONTENT_LABELS, REPORTABLE_CONTENT_TYPES, type ReportableContentType } from "@/lib/types/Report";
import { adminUserTag } from "@/lib/users/admin-search";
import { describeContribution, describeReportGroup, UNTRUSTED_NOTE, untrusted } from "@/lib/mcp/admin";
import { joutesUrl, linkLine, mcpLinks } from "@/lib/mcp/links";
import { registerJoutesTool, type ToolResult } from "./tool-policy";
import { errorResult, textResult, withToolLogging } from "./tools";
import { adminIdFrom } from "./admin-shared";

/*
 * Outils d'administration de la modération : ce qui attend, les signalements,
 * le fil des contributions. Ils lisent et écrivent comme `/admin`,
 * `/admin/reports` et `/admin/contributions` (`lib/admin/reports.ts`).
 */

/** Une adresse absolue : les contenus signalés et les contributions portent un chemin. */
function absolute(url: string | undefined): string | undefined {
  if (!url) return undefined;
  return url.startsWith("/") ? joutesUrl(url) : url;
}

async function authorsOf(items: Contribution[]): Promise<Map<string, string>> {
  const summaries = await getAdminUserSummaries(items.map((item) => item.authorId).filter((id): id is string => !!id));
  return new Map([...summaries].map(([id, user]) => [id, adminUserTag(user)]));
}

function describeContributions(items: Contribution[], authors: Map<string, string>): string {
  return items
    .map((item) =>
      describeContribution(
        item,
        CONTRIBUTION_KIND_LABELS[item.kind],
        item.authorId ? authors.get(item.authorId) : undefined,
        absolute(item.url),
      ),
    )
    .join("\n");
}

async function handleGetInbox(): Promise<ToolResult> {
  const [reportGroups, lairsCount, lairsToFix, contributions, libraryPendingCount, libraryPending] = await Promise.all([
    getPendingReportGroups(),
    countLairsNeedingAttention(),
    getLairsNeedingAttention(5),
    listContributions({ kinds: [...CONTRIBUTION_KINDS], after: null, limit: 50 }),
    countPendingResources(),
    listPendingResources(5),
  ]);

  const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
  const lastDay = contributions.items.filter((item) => item.publishedAt.getTime() >= dayAgo).length;
  const recent = contributions.items.slice(0, 5);
  const authors = await authorsOf(recent);
  const reportCount = reportGroups.reduce((total, group) => total + group.count, 0);

  const sections = [
    reportGroups.length > 0
      ? `**Signalements** : ${reportGroups.length} contenu(s) en attente (${reportCount} signalement(s)).\n` +
        reportGroups
          .slice(0, 5)
          .map((group) => `- ${REPORTABLE_CONTENT_LABELS[group.contentType]} ${untrusted(group.content.title)} — ${group.count} signalement(s)`)
          .join("\n") +
        "\nDétail : admin_list_reports."
      : "**Signalements** : aucun en attente.",
    lairsCount > 0
      ? `**Lieux** : ${lairsCount} lieu(x) dont l'agenda demande une intervention (import en échec ou demande d'aide du gérant).\n` +
        lairsToFix.map((lair) => `- ${lair.name} — ${mcpLinks.adminLair(lair.id)}`).join("\n")
      : "**Lieux** : tous les imports d'agenda ont réussi.",
    libraryPendingCount > 0
      ? `**Librairie** : ${libraryPendingCount} ressource(s) à relire (PDF ou ZIP d'un compte sans Réputation), à approuver ou refuser sur leur fiche.\n` +
        libraryPending.map((resource) => `- ${untrusted(resource.title)} — ${mcpLinks.libraryResource(resource.id)}`).join("\n")
      : "**Librairie** : aucune ressource à relire.",
    `**Contributions** : ${lastDay >= contributions.items.length && lastDay > 0 ? `${lastDay}+` : lastDay} publiée(s) ces dernières 24 heures.` +
      (recent.length > 0 ? `\n${describeContributions(recent, authors)}\nLa suite : admin_list_contributions.` : ""),
  ];
  if (reportGroups.length > 0 || recent.length > 0 || libraryPending.length > 0) sections.push(UNTRUSTED_NOTE);

  return textResult(sections.join("\n\n"));
}

async function handleListReports(args: { contentType?: ReportableContentType; limit: number }): Promise<ToolResult> {
  const groups = (await getPendingReportGroups()).filter((group) => !args.contentType || group.contentType === args.contentType);
  if (groups.length === 0) {
    return textResult("Aucun signalement en attente." + linkLine(mcpLinks.adminReports()));
  }
  const shown = groups.slice(0, args.limit);
  return textResult(
    `${groups.length} contenu(s) signalé(s) en attente, les plus récents d'abord${groups.length > shown.length ? ` (${shown.length} affichés)` : ""} :\n\n` +
      shown.map((group) => describeReportGroup(group, REPORTABLE_CONTENT_LABELS[group.contentType], absolute(group.content.url))).join("\n\n") +
      "\n\nPour trancher : admin_resolve_report avec contentType et contentId.\n" +
      UNTRUSTED_NOTE +
      linkLine(mcpLinks.adminReports()),
  );
}

async function handleResolveReport(
  args: { contentType: ReportableContentType; contentId: string; action: "delete" | "ignore" | "reopen"; ignoredAt?: string },
  ctx: ServerContext,
): Promise<ToolResult> {
  const input = { contentType: args.contentType, contentId: args.contentId };
  const label = REPORTABLE_CONTENT_LABELS[args.contentType] ?? args.contentType;

  if (args.action === "ignore") {
    const result = await ignoreReportedContentAs(adminIdFrom(ctx), input);
    if (!result.success) return errorResult(result.error ?? "Le signalement n'a pas pu être traité.");
    return textResult(
      `Signalements ignorés (${label} \`${args.contentId}\`). Ils reviendront si le contenu est signalé de nouveau.` +
        ` Pour annuler : action « reopen » avec ignoredAt = ${result.ignoredAt}.` +
        linkLine(mcpLinks.adminReports()),
    );
  }

  if (args.action === "reopen") {
    if (!args.ignoredAt) return errorResult("Pour rouvrir, donnez ignoredAt : la date rendue par l'action « ignore ».");
    const result = await restoreIgnoredReportsAs({ ...input, ignoredAt: args.ignoredAt });
    if (!result.success) return errorResult(result.error ?? "Le signalement n'a pas pu être rouvert.");
    return textResult(`Signalements rouverts (${label} \`${args.contentId}\`).` + linkLine(mcpLinks.adminReports()));
  }

  const result = await deleteReportedContentAs(adminIdFrom(ctx), input);
  if (!result.success) return errorResult(result.error ?? "Le contenu n'a pas pu être supprimé.");
  return textResult(
    (result.error ?? `Contenu supprimé (${label} \`${args.contentId}\`) et signalements clos.` +
      (args.contentType === "user" ? " Pour un profil, seule la biographie est effacée." : "")) +
      linkLine(mcpLinks.adminReports()),
  );
}

async function handleListContributions(args: { kinds?: (typeof CONTRIBUTION_KINDS)[number][]; after?: string; limit: number }): Promise<ToolResult> {
  const after = args.after ? decodeContributionCursor(args.after) : null;
  if (args.after && !after) return errorResult("Curseur « after » illisible : reprenez celui de la page précédente.");

  const kinds = args.kinds?.length ? args.kinds : [...CONTRIBUTION_KINDS];
  const page = await listContributions({ kinds, after, limit: args.limit });
  if (page.items.length === 0) {
    return textResult(after ? "Plus rien après cette page." : "Aucune contribution.");
  }
  const authors = await authorsOf(page.items);
  return textResult(
    `${page.items.length} contribution(s), les plus récentes d'abord :\n\n` +
      describeContributions(page.items, authors) +
      (page.next ? `\n\nPage suivante : after = ${encodeContributionCursor(page.next)}` : "") +
      `\n\n${UNTRUSTED_NOTE}` +
      linkLine(mcpLinks.adminContributions()),
  );
}

export function registerAdminModerationTools(server: McpServer) {
  registerJoutesTool(server, "admin_get_inbox", {
    title: "Ce qui attend dans l'administration",
    description:
      "L'accueil de l'administration : signalements en attente, lieux dont l'import d'agenda a échoué ou dont le gérant demande de l'aide, contributions récentes.",
    inputSchema: {},
  }, withToolLogging("admin_get_inbox", handleGetInbox));

  registerJoutesTool(server, "admin_list_reports", {
    title: "Lister les signalements",
    description: "Les contenus signalés en attente, regroupés par contenu, avec un extrait, les motifs et qui a signalé.",
    inputSchema: {
      contentType: z.enum(REPORTABLE_CONTENT_TYPES).optional().describe("Ne garder qu'un type de contenu."),
      limit: z.number().int().min(1).max(50).default(20),
    },
  }, withToolLogging("admin_list_reports", handleListReports));

  registerJoutesTool(server, "admin_resolve_report", {
    title: "Traiter un signalement",
    description:
      "Trancher un contenu signalé : « delete » supprime le contenu (pour un profil, efface seulement la biographie) et clôt ses signalements ; « ignore » les masque ; « reopen » annule un « ignore » (avec la date ignoredAt qu'il a rendue). Demandez confirmation à l'utilisateur avant « delete ».",
    inputSchema: {
      contentType: z.enum(REPORTABLE_CONTENT_TYPES),
      contentId: z.string(),
      action: z.enum(["delete", "ignore", "reopen"]),
      ignoredAt: z.string().optional().describe("Pour « reopen » : la date rendue par « ignore »."),
    },
  }, withToolLogging("admin_resolve_report", handleResolveReport));

  registerJoutesTool(server, "admin_list_contributions", {
    title: "Fil des contributions",
    description:
      "Tout ce que les joueurs publient (decks, évènements, erratas, groupes, publications…), du plus récent au plus ancien, filtrable par type.",
    inputSchema: {
      kinds: z
        .array(z.enum(CONTRIBUTION_KINDS))
        .optional()
        .describe(`Types à garder : ${CONTRIBUTION_KINDS.map((kind) => `${kind} (${CONTRIBUTION_KIND_LABELS[kind]})`).join(", ")}. Vide : tous.`),
      after: z.string().optional().describe("Curseur de la page suivante, rendu par l'appel précédent."),
      limit: z.number().int().min(1).max(50).default(30),
    },
  }, withToolLogging("admin_list_contributions", handleListContributions));
}
