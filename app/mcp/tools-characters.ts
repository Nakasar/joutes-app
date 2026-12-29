import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { z } from "zod";

import { CharacterError, applyCharacterOps, closeCampaignSession, createCharacter, getCharacterView, listCampaignCharacters, listMyCharacters } from "@/lib/db/characters";
import { CampaignError, getCampaign, listCampaignsForUser } from "@/lib/db/campaigns";
import { getLatestTemplateVersion, getTemplateInfo, listTemplatesForCreation, SheetTemplateError } from "@/lib/db/sheet-templates";
import { describeCharacterLine, describeSheet, describeWritable } from "@/lib/mcp/characters";
import { linkLine, mcpLinks } from "@/lib/mcp/links";
import { describeTemplateForAi } from "@/lib/sheets/describe";
import { sheetOpsSchema, SheetOpError } from "@/lib/sheets/ops";
import { registerJoutesTool, userIdFrom, type ToolResult } from "./tool-policy";
import { errorResult, resolveGame, textResult, withToolLogging } from "./tools";

/*
 * Les fiches de personnage de jeu de rôle : lister, lire, créer et modifier
 * les miennes (ou, MJ, les champs ouverts au MJ de ma campagne), lire la
 * tablée d'une campagne et clore une séance.
 */

const LOCALE = "fr";

function refused(error: unknown): ToolResult {
    if (error instanceof CharacterError || error instanceof CampaignError || error instanceof SheetTemplateError || error instanceof SheetOpError) {
        return errorResult(error.message);
    }
    throw error;
}

async function handleList(args: { archived?: boolean }, extra: ServerContext): Promise<ToolResult> {
    const userId = userIdFrom(extra)!;
    const characters = await listMyCharacters(userId, { archived: args.archived, locale: LOCALE });
    const campaigns = await listCampaignsForUser(userId);
    return textResult(
        [
            characters.length ? `${characters.length} personnage(s) :` : "Aucun personnage.",
            ...characters.map(describeCharacterLine),
            campaigns.length ? `\nMes campagnes :\n${campaigns.map((campaign) => `- ${campaign.name} [${campaign.id}] (${campaign.playGroupName ? `groupe ${campaign.playGroupName}` : "entre amis"}${campaign.gameName ? `, ${campaign.gameName}` : ""}, ${campaign.sessionCount} séance(s))`).join("\n")}` : "",
            linkLine(mcpLinks.characters()),
        ]
            .filter(Boolean)
            .join("\n"),
    );
}

async function describeCharacter(id: string, userId: string): Promise<string | null> {
    const view = await getCharacterView(id, userId, { locale: LOCALE });
    if (!view) return null;
    const { character, body, access } = view;
    return [
        `${character.name || "Sans nom"} [${character.id}] — ${view.templateName}${character.gameName ? ` (${character.gameName})` : ""}`,
        access.isOwner ? "" : `Fiche de ${character.ownerName ?? "un autre joueur"}${access.isGm ? " ; vous êtes MJ de sa campagne" : ""}.`,
        view.update ? `Une nouvelle version du modèle existe (v${view.update.version}) : à adopter depuis la fiche.` : "",
        "",
        describeSheet(body, character),
        "",
        access.isOwner || (access.isGm && character.gmCanEdit) ? describeWritable(body, character.extraFields, { gm: !access.isOwner }) : "",
        linkLine(mcpLinks.character(character.id)),
    ]
        .filter((line, index, lines) => line !== "" || lines[index - 1] !== "")
        .join("\n");
}

async function handleGet(args: { characterId: string }, extra: ServerContext): Promise<ToolResult> {
    const text = await describeCharacter(args.characterId, userIdFrom(extra)!);
    return text ? textResult(text) : errorResult("Fiche introuvable.");
}

async function handleTemplates(args: { gameName?: string; templateId?: string }, extra: ServerContext): Promise<ToolResult> {
    const userId = userIdFrom(extra)!;
    if (args.templateId) {
        // Même règle que la route HTTP : un modèle privé d'un autre joueur reste introuvable.
        if (!(await getTemplateInfo(args.templateId, userId, LOCALE))) return errorResult("Modèle introuvable.");
        const latest = await getLatestTemplateVersion(args.templateId, args.templateId.startsWith("official:") ? LOCALE : undefined);
        if (!latest) return errorResult("Modèle introuvable.");
        return textResult(`Modèle ${args.templateId}, version ${latest.version} :\n\n${describeTemplateForAi(latest.body)}`);
    }
    const game = args.gameName ? await resolveGame(args.gameName) : null;
    if (args.gameName && !game) return errorResult(`Jeu « ${args.gameName} » introuvable.`);
    const templates = await listTemplatesForCreation(userId, LOCALE, game?._id.toString());
    return textResult(
        templates
            .map((template) => `- ${template.name} [${template.id}]${template.official ? " (officiel Joutes)" : template.ownerName ? ` (par ${template.ownerName})` : ""}${template.gameName ? `, ${template.gameName}` : ""}, v${template.version}`)
            .join("\n") || "Aucun modèle.",
    );
}

async function handleCreate(
    args: { templateId: string; name?: string; values?: Record<string, unknown>; campaignId?: string; playGroupId?: string },
    extra: ServerContext,
): Promise<ToolResult> {
    const userId = userIdFrom(extra)!;
    try {
        const id = await createCharacter(userId, { ...args, locale: LOCALE });
        return textResult(`Personnage créé.\n\n${await describeCharacter(id, userId)}`);
    } catch (error) {
        return refused(error);
    }
}

async function handleUpdate(args: { characterId: string; ops: unknown }, extra: ServerContext): Promise<ToolResult> {
    const parsed = sheetOpsSchema.safeParse(args.ops);
    if (!parsed.success) return errorResult(`Opérations invalides : ${parsed.error.issues.map((issue) => `${issue.path.join(".")} — ${issue.message}`).join(" ; ")}`);
    const userId = userIdFrom(extra)!;
    try {
        await applyCharacterOps(args.characterId, userId, parsed.data);
        return textResult(`Fiche modifiée.\n\n${await describeCharacter(args.characterId, userId)}`);
    } catch (error) {
        return refused(error);
    }
}

async function handleTable(args: { campaignId: string }, extra: ServerContext): Promise<ToolResult> {
    const userId = userIdFrom(extra)!;
    const campaign = await getCampaign(args.campaignId);
    if (!campaign) return errorResult("Campagne introuvable.");
    const characters = await listCampaignCharacters(args.campaignId, userId, LOCALE);
    if (!characters.length && campaign.gmUserId !== userId) return errorResult("Campagne introuvable.");
    return textResult(
        [
            `${campaign.name} — MJ ${campaign.gmName ?? "?"}, ${campaign.sessionCount} séance(s)${campaign.gameName ? `, ${campaign.gameName}` : ""}`,
            ...characters.map((entry) => `${describeCharacterLine(entry)}${entry.ownerName ? ` — joué par ${entry.ownerName}` : ""}`),
            linkLine(mcpLinks.campaign(campaign.playGroupId, campaign.id)),
        ].join("\n"),
    );
}

async function handleCloseSession(args: { campaignId: string; xp?: number; label?: string }, extra: ServerContext): Promise<ToolResult> {
    try {
        const result = await closeCampaignSession(args.campaignId, userIdFrom(extra)!, args);
        return textResult(`Séance ${result.session} close : ${result.characters} fiche(s) mises à jour${args.xp ? ` (+${args.xp} XP chacune)` : ""}, une version gardée dans leur historique.`);
    } catch (error) {
        return refused(error);
    }
}

const OPS_HELP =
    "Opérations, appliquées dans l'ordre : {op:'set', key, value} remplace une valeur (forme donnée par get_character) ; " +
    "{op:'inc', key, by, part?:'current'|'temp'|'aggravated'} ajoute à un nombre ou à une jauge (dégâts négatifs : les PV temporaires partent d'abord ; sur une jauge à dégâts aggravés, +1 marque un dégât superficiel, ou aggravé avec part) ; " +
    "{op:'part', key, part:'current'|'temp'|'max'|'aggravated', value} fixe une partie de jauge ; {op:'rank', key, row, value} fixe le rang d'une compétence ; " +
    "{op:'note', key, row, value|null} écrit la précision d'une compétence (spécialité) quand la liste en prend ; " +
    "{op:'rest', rest} applique un repos ; {op:'override', node, value|null} force (ou rend au calcul) une valeur calculée.";

export function registerCharacterTools(server: McpServer) {
    registerJoutesTool(server, "list_my_characters", {
        title: "List my characters",
        description: "Mes personnages de jeu de rôle (nom, modèle de fiche, jeu, campagne, partage, jauge principale) et mes campagnes.",
        inputSchema: { archived: z.boolean().optional().describe("Lister les personnages archivés") },
    }, withToolLogging("list_my_characters", handleList));

    registerJoutesTool(server, "get_character", {
        title: "Get character",
        description:
            "Lire une fiche de personnage section par section, valeurs calculées comprises (modificateurs, compétences, jauges), " +
            "et la liste des champs modifiables avec la forme de leur valeur. Une fiche d'un autre joueur ne montre pas ses champs privés.",
        inputSchema: { characterId: z.string() },
    }, withToolLogging("get_character", handleGet));

    registerJoutesTool(server, "list_sheet_templates", {
        title: "List sheet templates",
        description:
            "Les modèles de fiche proposés pour créer un personnage (officiels Joutes : D&D 2024, Star Wars Edge, L'Appel de Cthulhu 7e ; les miens ; ceux de la communauté). " +
            "Avec templateId, décrit les champs du modèle et la forme de leurs valeurs, pour create_character.",
        inputSchema: {
            gameName: z.string().optional().describe("Mettre d'abord les modèles de ce jeu"),
            templateId: z.string().optional(),
        },
    }, withToolLogging("list_sheet_templates", handleTemplates));

    registerJoutesTool(server, "create_character", {
        title: "Create character",
        description:
            "Créer un personnage à partir d'un modèle de fiche (list_sheet_templates), avec des valeurs de départ par clé de champ. " +
            "Rattaché à une campagne (list_my_characters) ou à un groupe de jeu, il est visible du groupe ; sinon privé.",
        inputSchema: {
            templateId: z.string(),
            name: z.string().optional(),
            values: z.record(z.string(), z.unknown()).optional().describe("Valeurs par clé, de la forme décrite par list_sheet_templates"),
            campaignId: z.string().optional(),
            playGroupId: z.string().optional(),
        },
    }, withToolLogging("create_character", handleCreate));

    registerJoutesTool(server, "update_character", {
        title: "Update character",
        description: `Modifier une fiche : la mienne, ou en tant que MJ de sa campagne les champs ouverts au MJ. ${OPS_HELP}`,
        inputSchema: { characterId: z.string(), ops: z.array(z.record(z.string(), z.unknown())).min(1).max(100) },
    }, withToolLogging("update_character", handleUpdate));

    registerJoutesTool(server, "get_campaign_table", {
        title: "Get campaign table",
        description: "La tablée d'une campagne : chaque personnage, son joueur et sa jauge principale (PV, blessures, santé mentale).",
        inputSchema: { campaignId: z.string() },
    }, withToolLogging("get_campaign_table", handleTable));

    registerJoutesTool(server, "close_campaign_session", {
        title: "Close campaign session",
        description:
            "Clore une séance de campagne (MJ seulement) : ajoute l'expérience donnée à chaque personnage de la campagne et garde une version « Séance N » de leur fiche.",
        inputSchema: {
            campaignId: z.string(),
            xp: z.number().int().min(0).optional(),
            label: z.string().optional().describe("Titre de la séance"),
        },
    }, withToolLogging("close_campaign_session", handleCloseSession));
}
