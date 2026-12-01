import { formatRange, type EditorInfo } from "@/lib/products/editor-info";
import { formatPlayDuration } from "@/lib/products/play-format";
import type { CommunityStats, Play, Tracking, TrackingStatus } from "@/lib/products/tracking";

/**
 * Textes des outils MCP du suivi des livres de jeu de rôle (issues #457 et
 * #460), sans base de données : ce que l'assistant lit d'une fiche, de son
 * suivi et de ce qu'en disent les membres.
 */

const STATUS: Record<TrackingStatus, string> = {
    toPlay: "à jouer",
    inProgress: "en cours",
    done: "joué",
    abandoned: "abandonné",
};

export function statusLabel(status: TrackingStatus, adventure: boolean): string {
    return status === "done" && !adventure ? "lu" : STATUS[status];
}

const OUTCOME: Record<Play["outcome"], string> = {
    inProgress: "en cours",
    finished: "terminée",
    abandoned: "abandonnée",
};

const TAG: Record<string, string> = {
    replay: "à rejouer",
    atmosphere: "ambiance réussie",
    beginners: "bon pour débuter",
    twists: "rebondissements",
    longPrep: "longue préparation",
    railroaded: "dirigiste",
    tooLong: "trop long",
};

const plural = (count: number, one: string, other: string) => `${count} ${count > 1 ? other : one}`;

/** Ce que dit l'éditeur, en quelques lignes ; le résumé pour le MJ seulement s'il est demandé. */
export function describeEditorInfo(info: EditorInfo, { withGmSummary = false } = {}): string[] {
    const lines: string[] = [];
    if (info.summary) lines.push(info.summary);
    const facts = [
        info.sessions ? `${formatRange(info.sessions)} séance(s)` : null,
        info.hours ? `${formatRange(info.hours)} h au total` : null,
        info.players ? `${formatRange(info.players)} joueurs` : null,
        info.level ? `niveau ${info.level}` : null,
        info.era ? `époque : ${info.era}` : null,
        info.themes.length > 0 ? `thèmes : ${info.themes.join(", ")}` : null,
        info.authors.length > 0 ? `auteurs : ${info.authors.join(", ")}` : null,
    ].filter(Boolean);
    if (facts.length > 0) lines.push(`Annoncé par l'éditeur : ${facts.join(" · ")}.`);
    if (info.scenarios.length > 0) lines.push(`Scénarios du recueil : ${info.scenarios.join(" · ")}.`);
    if (info.gmSummary) {
        lines.push(
            withGmSummary
                ? `Résumé pour le MJ (révèle l'intrigue) : ${info.gmSummary}`
                : "Un résumé pour le MJ existe ; il révèle l'intrigue (includeGmSummary pour le lire).",
        );
    }
    return lines;
}

/** « Sur Joutes » : anonyme, et muet sous les seuils de la fiche. */
export function describeCommunity(community: CommunityStats | null, adventure: boolean): string | null {
    if (!community || community.members === 0) return null;
    const parts = [
        `${adventure ? "Joué" : "Lu"} par ${plural(community.members, "membre", "membres")} de Joutes` +
            (community.gms > 0 ? ` (dont ${community.gms} en MJ)` : ""),
    ];
    if (community.minutes !== undefined || community.sessions !== undefined) {
        const duration = [
            community.sessions !== undefined ? `${Math.round(community.sessions * 10) / 10} séance(s)` : null,
            community.minutes !== undefined ? formatPlayDuration(community.minutes) : null,
        ].filter(Boolean);
        parts.push(`durée constatée en moyenne : ${duration.join(", ")} (d'après ${plural(community.plays, "partie", "parties")})`);
    }
    if (community.rating !== undefined) {
        const tags = community.tags.map(({ tag, count }) => `${TAG[tag] ?? tag} (${count})`).join(", ");
        parts.push(
            `avis moyen ${community.rating.toLocaleString("fr-FR", { maximumFractionDigits: 1 })}/5 sur ${plural(community.reviews, "avis", "avis")}` +
                (tags ? ` — ${tags}` : ""),
        );
    }
    return `Sur Joutes : ${parts.join(" ; ")}.`;
}

export function describePlay(play: Play): string {
    const when = [play.startedAt, play.endedAt].filter(Boolean);
    const facts = [
        play.role === "gm" ? "en MJ" : "en joueur",
        play.scenario ? `« ${play.scenario} »` : null,
        play.with ? `avec ${play.with}` : null,
        when.length === 2 && when[0] !== when[1] ? `du ${when[0]} au ${when[1]}` : when[0] ? `le ${when[0]}` : null,
        play.sessions ? plural(play.sessions, "séance", "séances") : null,
        play.minutes ? formatPlayDuration(play.minutes) : null,
        play.players ? plural(play.players, "joueur", "joueurs") : null,
        OUTCOME[play.outcome],
        play.rating ? `${play.rating}/5` : null,
        play.tags?.length ? play.tags.map((tag) => TAG[tag] ?? tag).join(", ") : null,
    ].filter(Boolean);
    return `- [${play.id}] ${facts.join(" · ")}${play.note ? `\n  Note : ${play.note}` : ""}`;
}

/** Le suivi personnel d'un titre, tel que la fiche le montre. */
export function describeTracking(tracking: Tracking | null, { adventure, scenarios }: { adventure: boolean; scenarios: string[] }): string {
    if (!tracking) return "Mon suivi : rien encore (pas de statut, ni partie, ni note).";
    const lines = [`Mon suivi : ${tracking.status ? statusLabel(tracking.status, adventure) : "sans statut"}.`];
    if (scenarios.length > 0) {
        lines.push(
            `Scénarios joués : ${tracking.parts.length}/${scenarios.length}` +
                (tracking.parts.length > 0 ? ` (${tracking.parts.join(" · ")})` : "") +
                ".",
        );
    }
    if (tracking.plays.length > 0) {
        lines.push(`Parties (${tracking.plays.length}) :`, ...tracking.plays.map(describePlay));
    }
    if (tracking.notes) lines.push(`Mes notes : ${tracking.notes}`);
    return lines.join("\n");
}
