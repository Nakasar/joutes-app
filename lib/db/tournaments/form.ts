import 'server-only';

// Listes de deck et formulaire d'inscription.

import { customAlphabet } from "nanoid";
import db from "@/lib/mongodb";
import {
  Tournament,
  TournamentDb,
  TournamentDecklist,
  TournamentForm,
  TournamentFormAnswer,
  TournamentFormField,
  TournamentPlayer,
  TournamentPlayerDb,
} from "@/lib/types/Tournament";
import { parseDecklistAnswer } from "@/lib/tournaments/decklist-parsing";
import { getPlayerById } from "@/lib/db/tournaments/players";
import {
  parseObjectId,
  PLAYERS,
  toPlayer,
  TournamentError,
  TOURNAMENTS,
} from "@/lib/db/tournaments/shared";

// Liste de deck d'un joueur. Modifier le contenu invalide la vérification
// précédente : une liste retouchée doit être revérifiée par l'arbitrage.
export async function updateDecklist(
  tournamentId: string,
  playerId: string,
  updates: { content?: string; checked?: boolean },
  actorUserId: string
): Promise<TournamentPlayer> {
  const player = await getPlayerById(tournamentId, playerId);
  if (!player) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }

  const now = new Date();
  const content = updates.content ?? player.decklist?.content ?? "";
  const contentChanged = updates.content !== undefined && updates.content !== player.decklist?.content;
  const checked = contentChanged && updates.checked === undefined ? false : updates.checked ?? player.decklist?.checked ?? false;

  const decklist: TournamentDecklist = {
    content,
    checked,
    checkedBy: checked ? actorUserId : undefined,
    checkedAt: checked ? now : undefined,
    updatedAt: now,
  };

  const tId = parseObjectId(tournamentId, "Tournoi");
  const pId = parseObjectId(playerId, "Joueur");
  const result = await db
    .collection<TournamentPlayerDb>(PLAYERS)
    .findOneAndUpdate({ _id: pId, tournamentId: tId }, { $set: { decklist } }, { returnDocument: "after" });
  if (!result) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }
  return toPlayer(result);
}

// ── Formulaire d'inscription ────────────────────────────────────────────────

const generateFormFieldId = customAlphabet("abcdefghijklmnopqrstuvwxyz0123456789", 10);

/**
 * Enregistre la configuration du formulaire. Les champs déjà existants gardent
 * leur identifiant — c'est lui qui rattache les réponses déjà données, un
 * renommage ou un réordonnancement ne doit rien perdre.
 */
export async function saveTournamentForm(
  tournamentId: string,
  input: {
    fields: {
      id?: string;
      type: TournamentFormField["type"];
      label: string;
      description?: string;
      required: boolean;
      options?: string[];
    }[];
    playerEditable: boolean;
    closesAt?: Date | null;
    lateSubmissions: boolean;
  }
): Promise<TournamentForm> {
  const _id = parseObjectId(tournamentId, "Tournoi");

  const seen = new Set<string>();
  const fields: TournamentFormField[] = input.fields.map((field) => {
    // Un identifiant absent ou déjà pris (copier-coller d'un champ) en reçoit
    // un neuf : deux champs partageant un id mélangeraient leurs réponses.
    const id = field.id && !seen.has(field.id) ? field.id : generateFormFieldId();
    seen.add(id);
    const choices = field.type === "single-choice" || field.type === "multiple-choice";
    return {
      id,
      type: field.type,
      label: field.label.trim(),
      description: field.description?.trim() || undefined,
      required: field.required,
      options: choices ? field.options?.map((option) => option.trim()).filter(Boolean) : undefined,
    };
  });

  const form: TournamentForm = {
    fields,
    playerEditable: input.playerEditable,
    closesAt: input.closesAt ?? undefined,
    lateSubmissions: input.lateSubmissions,
  };

  const result = await db
    .collection<TournamentDb>(TOURNAMENTS)
    .findOneAndUpdate(
      { _id },
      { $set: { registrationForm: form, updatedAt: new Date() } },
      { returnDocument: "after" }
    );
  if (!result) {
    throw new TournamentError("not-found", "Tournoi non trouvé");
  }
  return form;
}

/**
 * Le joueur peut-il encore modifier ses réponses ? Deux verrous indépendants :
 * l'organisateur peut fermer la modification, et poser une date limite.
 */
export function formIsOpenForPlayer(tournament: Tournament, now = new Date()): boolean {
  const form = tournament.registrationForm;
  if (!form || form.fields.length === 0) return false;
  if (!form.playerEditable) return false;
  return !form.closesAt || form.closesAt.getTime() > now.getTime();
}

/**
 * La saisie normale est close, mais l'organisateur accepte encore les réponses
 * tardives : le joueur peut répondre, et ce qu'il enregistre est marqué.
 */
export function formIsInLateWindow(tournament: Tournament, now = new Date()): boolean {
  const form = tournament.registrationForm;
  if (!form || form.fields.length === 0) return false;
  return form.lateSubmissions && !formIsOpenForPlayer(tournament, now);
}

/** Le joueur peut-il enregistrer une réponse, dans les temps ou tardivement ? */
export function formAcceptsPlayerAnswers(tournament: Tournament, now = new Date()): boolean {
  return formIsOpenForPlayer(tournament, now) || formIsInLateWindow(tournament, now);
}

export function assertFormAcceptsPlayerAnswers(tournament: Tournament): void {
  const form = tournament.registrationForm;
  if (!form || form.fields.length === 0) {
    throw new TournamentError("not-found", "Ce tournoi n'a pas de formulaire");
  }
  if (formAcceptsPlayerAnswers(tournament)) return;
  if (!form.playerEditable) {
    throw new TournamentError("forbidden", "Les réponses ne sont plus modifiables");
  }
  throw new TournamentError("forbidden", "La date limite de réponse est dépassée");
}

/**
 * Enregistre les réponses d'un joueur. L'envoi porte le formulaire entier :
 * un champ absent de l'envoi voit sa réponse effacée.
 *
 * `enforceRequired` n'est levé que pour les saisies venues de l'organisation :
 * elle recopie parfois un formulaire papier incomplet, et refuser la saisie
 * lui ferait perdre ce qu'elle a. Un joueur, lui, doit répondre à tout.
 *
 * `markLate` signale les réponses enregistrées hors délai. Une réponse dont la
 * valeur n'a pas bougé est reconduite telle quelle : rouvrir le formulaire
 * hors délai ne doit pas rendre tardif ce qui a été répondu dans les temps.
 */
export async function saveFormAnswers(
  tournament: Tournament,
  playerId: string,
  answers: {
    fieldId: string;
    text?: string;
    number?: number;
    choices?: string[];
    card?: TournamentFormAnswer["card"];
    decklist?: string;
  }[],
  { enforceRequired, markLate = false }: { enforceRequired: boolean; markLate?: boolean }
): Promise<TournamentFormAnswer[]> {
  const form = tournament.registrationForm;
  if (!form || form.fields.length === 0) {
    throw new TournamentError("not-found", "Ce tournoi n'a pas de formulaire");
  }

  const player = await getPlayerById(tournament.id, playerId);
  if (!player) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }

  const submitted = new Map(answers.map((answer) => [answer.fieldId, answer]));
  const previous = new Map((player.formAnswers ?? []).map((answer) => [answer.fieldId, answer]));
  const now = new Date();

  const saved: TournamentFormAnswer[] = [];
  for (const field of form.fields) {
    const answer = submitted.get(field.id);
    const before = previous.get(field.id);
    const value = answer
      ? await normalizeAnswer(field, answer, before, tournament.gameId, now)
      : null;

    if (!value) {
      if (field.required && enforceRequired) {
        throw new TournamentError("invalid", `« ${field.label} » est obligatoire`);
      }
      continue;
    }

    // Valeur inchangée : on garde la réponse d'origine, avec sa date et son
    // éventuelle marque de retard.
    if (before && sameAnswerValue(before, value)) {
      saved.push(before);
      continue;
    }
    saved.push(markLate ? { ...value, late: true } : value);
  }

  const tId = parseObjectId(tournament.id, "Tournoi");
  const pId = parseObjectId(playerId, "Joueur");
  const result = await db
    .collection<TournamentPlayerDb>(PLAYERS)
    .findOneAndUpdate(
      { _id: pId, tournamentId: tId },
      { $set: { formAnswers: saved } },
      { returnDocument: "after" }
    );
  if (!result) {
    throw new TournamentError("not-found", "Joueur non trouvé");
  }
  return saved;
}

/**
 * Deux réponses portent-elles la même valeur ? Un champ n'en porte qu'une
 * sorte, il suffit donc de comparer chaque clé : identifiant pour une carte,
 * contenu retenu pour une liste de deck (le résultat de l'analyse en découle).
 * Deux envois du même lien se comparent donc sur les cartes récupérées : un
 * deck inchangé chez Piltover Archive ne compte pas comme une nouvelle
 * réponse, un deck modifié entre-temps si.
 */
function sameAnswerValue(a: TournamentFormAnswer, b: TournamentFormAnswer): boolean {
  const choicesA = a.choices ?? [];
  const choicesB = b.choices ?? [];
  return (
    a.text === b.text &&
    a.number === b.number &&
    choicesA.length === choicesB.length &&
    choicesA.every((choice, index) => choice === choicesB[index]) &&
    (a.card?.cardId ?? null) === (b.card?.cardId ?? null) &&
    (a.decklist?.input ?? null) === (b.decklist?.input ?? null)
  );
}

/**
 * Réponse retenue pour un champ, ou null si le joueur n'a rien répondu. Chaque
 * type ne lit que la clé qui le concerne : une réponse envoyée dans la
 * mauvaise clé est ignorée plutôt que stockée sous un type qui ne l'affichera
 * jamais.
 */
async function normalizeAnswer(
  field: TournamentFormField,
  answer: {
    text?: string;
    number?: number;
    choices?: string[];
    card?: TournamentFormAnswer["card"];
    decklist?: string;
  },
  previous: TournamentFormAnswer | undefined,
  gameId: string | undefined,
  now: Date
): Promise<TournamentFormAnswer | null> {
  const base = { fieldId: field.id, updatedAt: now };

  switch (field.type) {
    case "text":
    case "long-text": {
      const text = answer.text?.trim();
      return text ? { ...base, text } : null;
    }
    case "number": {
      return typeof answer.number === "number" && Number.isFinite(answer.number)
        ? { ...base, number: answer.number }
        : null;
    }
    case "single-choice":
    case "multiple-choice": {
      // Les choix hors options sont écartés : l'organisateur a pu retirer une
      // option depuis, et un formulaire ouvert reste modifiable côté client.
      const options = new Set(field.options ?? []);
      const choices = (answer.choices ?? []).filter((choice) => options.has(choice));
      const kept = field.type === "single-choice" ? choices.slice(0, 1) : choices;
      return kept.length > 0 ? { ...base, choices: kept } : null;
    }
    case "card": {
      return answer.card ? { ...base, card: answer.card } : null;
    }
    case "decklist": {
      const input = answer.decklist?.trim();
      if (!input) return null;
      // Liste inchangée : l'analyse précédente est conservée telle quelle,
      // inutile de rappeler Piltover Archive à chaque enregistrement. Un lien
      // ou un code renvoyé ne correspond jamais à ce qui est stocké (des
      // cartes) : il est relu, et c'est le deck du moment qui fait foi.
      if (previous?.decklist && previous.decklist.input === input) {
        return { ...base, decklist: previous.decklist };
      }
      return { ...base, decklist: await parseDecklistAnswer(gameId, input) };
    }
  }
}
