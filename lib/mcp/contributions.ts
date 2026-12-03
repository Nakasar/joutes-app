/**
 * Les textes des outils MCP des contributions : ce qu'un assistant lit d'une
 * proposition, d'une file ou de la situation d'un contributeur.
 *
 * Module pur, sans base : l'outil (`app/mcp/tools-contributions.ts`) lit les
 * données et passe ici des valeurs simples.
 */

import {
  PROPOSAL_KIND_LABELS_FR,
  PROPOSAL_STATUS_LABELS_FR,
  REJECT_REASON_LABELS_FR,
  type FieldValue,
  type ProposalChanges,
  type ProposalKind,
  type ProposalStatus,
  type RejectReason,
} from "@/lib/contributions/proposals";
import { RANK_LABELS_FR, type ContributorRank } from "@/lib/contributions/reputation";

export type McpProposal = {
  id: string;
  kind: ProposalKind;
  status: ProposalStatus;
  gameName: string;
  targetName: string;
  lang?: string;
  changes: ProposalChanges;
  source: string;
  message?: string;
  score: { for: number; against: number };
  points?: number;
  createdAt: Date;
  decision?: { reason?: RejectReason; message?: string; dueAt?: Date };
  author?: { name: string; rank: ContributorRank };
};

function day(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function formatValue(value: FieldValue | null): string {
  if (value === null) return "(vide)";
  if (Array.isArray(value)) return value.join(", ");
  if (typeof value === "boolean") return "oui";
  const text = String(value);
  return text.length > 300 ? `${text.slice(0, 297)}…` : text;
}

/** Une ligne de liste : type, fiche, jeu, statut, points, date. */
export function describeProposalLine(proposal: McpProposal): string {
  const status = PROPOSAL_STATUS_LABELS_FR[proposal.status];
  const points = proposal.status === "published" ? ` · +${proposal.points ?? 0}` : "";
  const score = proposal.status === "pending" && proposal.score.for + proposal.score.against > 0 ? ` · ${proposal.score.for} pour, ${proposal.score.against} contre` : "";
  const lang = proposal.lang ? ` → ${proposal.lang}` : "";
  let line = `- [${proposal.id}] ${PROPOSAL_KIND_LABELS_FR[proposal.kind]} · ${proposal.targetName}${lang} (${proposal.gameName}) · ${status}${points}${score} · ${day(proposal.createdAt)}`;
  if (proposal.status === "changesRequested" && proposal.decision?.message) {
    line += `\n  À corriger${proposal.decision.dueAt ? ` avant le ${day(proposal.decision.dueAt)}` : ""} : « ${proposal.decision.message} »`;
  }
  if ((proposal.status === "rejected" || proposal.status === "reverted") && proposal.decision?.reason) {
    line += `\n  Motif : ${REJECT_REASON_LABELS_FR[proposal.decision.reason]}${proposal.decision.message ? ` · « ${proposal.decision.message} »` : ""}`;
  }
  return line;
}

/** Une proposition en entier, pour la relire : qui, quoi, la source, et chaque champ avant et après. */
export function describeProposal(proposal: McpProposal): string {
  const lines = [
    `${PROPOSAL_KIND_LABELS_FR[proposal.kind]} · ${proposal.targetName}${proposal.lang ? ` → ${proposal.lang}` : ""} (${proposal.gameName})`,
    `Id : ${proposal.id} · ${PROPOSAL_STATUS_LABELS_FR[proposal.status]} · déposée le ${day(proposal.createdAt)}`,
  ];
  if (proposal.author) lines.push(`Auteur : ${proposal.author.name} (${RANK_LABELS_FR[proposal.author.rank]})`);
  lines.push(`Source : ${proposal.source}`);
  if (proposal.message) lines.push(`Message : « ${proposal.message} »`);
  if (proposal.status === "pending") lines.push(`Avis : ${proposal.score.for} pour, ${proposal.score.against} contre (seuil 3)`);
  lines.push("", "Changements :");
  for (const [path, change] of Object.entries(proposal.changes)) {
    const field = path.startsWith("attributes.") ? path.slice("attributes.".length) : path;
    lines.push(
      change.before === null
        ? `- ${field} : ${formatValue(change.after)}`
        : `- ${field} : ${formatValue(change.before)} → ${formatValue(change.after)}`
    );
  }
  return lines.join("\n");
}

export type McpStanding = {
  reputation: number;
  rank: ContributorRank;
  next: ContributorRank | null;
  toNext: number;
  published: number;
  reviews: number;
  trusted: boolean;
  trustMissing: string[];
  suspendedUntil?: Date;
  rights: { review: boolean; weight: number; requestChanges: boolean; revert: boolean };
  admin: boolean;
  counts: Partial<Record<ProposalStatus, number>>;
  position: number | null;
};

/** Où en est un contributeur : rang, Réputation, confiance, droits, propositions. */
export function describeStanding(standing: McpStanding): string {
  const lines = [
    `Rang : ${RANK_LABELS_FR[standing.rank]} · ${standing.reputation} Réputation${standing.position ? ` · ${standing.position}e au classement` : ""}`,
    standing.next ? `Rang suivant : ${RANK_LABELS_FR[standing.next]}, encore ${standing.toNext} Réputation.` : "Rang le plus haut atteint.",
    `Publiées : ${standing.published} · relectures : ${standing.reviews}`,
    standing.trusted
      ? "En confiance : vos corrections sont publiées sans relecture (les créations de produit restent relues)."
      : `Pas encore en confiance${standing.trustMissing.length ? ` : ${standing.trustMissing.join(" ; ")}` : ""}.`,
  ];
  if (standing.suspendedUntil) lines.push(`Contributions suspendues jusqu'au ${day(standing.suspendedUntil)}.`);
  if (standing.admin) lines.push("Administrateur : vous publiez et tranchez seul.");
  else if (standing.rights.review) {
    lines.push(
      `Vous relisez (avis de poids ${standing.rights.weight})` +
        `${standing.rights.requestChanges ? ", pouvez demander des modifications" : ""}` +
        `${standing.rights.revert ? " et annuler une publication" : ""}.`
    );
  } else lines.push("La relecture s'ouvre au rang Écuyer (50 Réputation).");
  const counts = (Object.entries(standing.counts) as [ProposalStatus, number][])
    .filter(([, count]) => count > 0)
    .map(([status, count]) => `${PROPOSAL_STATUS_LABELS_FR[status].toLowerCase()} ${count}`);
  if (counts.length > 0) lines.push(`Vos propositions : ${counts.join(", ")}.`);
  return lines.join("\n");
}

/** Ce qu'un dépôt a donné, en une phrase. */
export function describeOutcome(outcome: { id: string; status: string; points: number; kind: ProposalKind; fields: number }): string {
  if (outcome.status === "published") {
    return `${PROPOSAL_KIND_LABELS_FR[outcome.kind]} publiée tout de suite (contributeur en confiance)${outcome.points > 0 ? ` : +${outcome.points} Réputation` : ""}. Id : ${outcome.id}.`;
  }
  return `${PROPOSAL_KIND_LABELS_FR[outcome.kind]} envoyée en relecture (${outcome.fields} champ${outcome.fields > 1 ? "s" : ""}). Elle sera publiée quand des contributeurs l'auront approuvée. Id : ${outcome.id}.`;
}
