/**
 * Ce que tout import de catalogue de cartes refait à l'identique pour ne pas
 * effacer ce que l'administration a saisi.
 *
 * Une carte ajoutée à la main ou retouchée garde ses valeurs ; la règle est
 * dans `lib/cards/import-guard.ts`. Ici, on relit la base, on bâtit les
 * écritures, et l'on remet dans l'index de recherche, d'après la base, les
 * cartes que l'import a ménagées — le document que l'import vient d'envoyer
 * pour elles porte les valeurs de la source, pas celles qui ont été gardées.
 *
 * Ce module ne s'exécute pas seul : il est importé par les `import-cards.ts`
 * de chaque jeu.
 */
import type { AnyBulkWriteOperation, Document, ObjectId } from "mongodb";
import db from "../../lib/mongodb.ts";
import meilisearch, { type CardIndexConfig } from "../../lib/meilisearch.ts";
import { getGameCardsForIndexing } from "../../lib/db/cards.ts";
import { toSearchDocument } from "../../lib/cards/search-document.ts";
import { importFieldsFor, isFieldKept, isHandled, mergePrintings, type StoredCardForImport } from "../../lib/cards/import-guard.ts";

const READ_BATCH = 1000;

/**
 * Cartes du jeu que l'administration a touchées (ajoutées à la main ou
 * retouchées), par identifiant. Les autres n'ont rien à protéger et ne sont
 * pas relues.
 */
export async function readHandledCards(gameId: ObjectId, ids: string[]): Promise<Map<string, StoredCardForImport>> {
  const handled = new Map<string, StoredCardForImport>();

  for (let offset = 0; offset < ids.length; offset += READ_BATCH) {
    const docs = await db
      .collection("cards")
      .find({
        gameId,
        id: { $in: ids.slice(offset, offset + READ_BATCH) },
        $or: [{ source: "manual" }, { manuallyEditedAt: { $exists: true } }, { manualFields: { $exists: true } }],
      })
      .toArray();

    for (const doc of docs) {
      if (typeof doc.id === "string" && isHandled(doc)) handled.set(doc.id, doc);
    }
  }

  return handled;
}

/** Ce qu'un import a gardé, pour le dire à la fin. */
export type ImportGuardReport = {
  /** Identifiant -> champs de la source laissés de côté. */
  kept: Map<string, string[]>;
};

export function newImportGuardReport(): ImportGuardReport {
  return { kept: new Map() };
}

/**
 * Écriture d'une carte importée : upsert par identifiant, champs ménagés selon
 * `importFieldsFor`, `source: "import"` posé seulement à la création.
 */
export function importCardWrite(
  card: Record<string, unknown> & { id: string },
  gameId: ObjectId,
  handled: Map<string, StoredCardForImport>,
  report: ImportGuardReport,
  options: {
    alwaysWritten?: readonly string[];
    /**
     * Champs que la source peut cesser de publier (un verso, une variante…) :
     * absents de la carte, ils sont retirés du document, sauf s'ils ont été
     * saisis à la main.
     */
    clearWhenMissing?: readonly string[];
    /** Document précis à mettre à jour, sans création (SWU, dont les identifiants se répètent). */
    filter?: Document;
  } = {}
): AnyBulkWriteOperation<Document> {
  const stored = handled.get(card.id);
  const { set, kept } = importFieldsFor(card, stored, options);
  if (kept.length > 0) report.kept.set(card.id, kept);
  const unset = Object.fromEntries(
    (options.clearWhenMissing ?? [])
      .filter((key) => (card[key] === undefined || card[key] === null) && !isFieldKept(stored, key))
      .map((key) => [key, ""])
  );
  // Un champ `null` de la source est retiré plutôt qu'écrit : les deux à la
  // fois seraient refusés par Mongo.
  for (const key of Object.keys(unset)) delete set[key];

  return {
    updateOne: {
      filter: options.filter ?? { id: card.id, gameId },
      update: {
        $set: { ...set, gameId },
        ...(Object.keys(unset).length > 0 ? { $unset: unset } : {}),
        // Distingue les cartes importées de celles ajoutées à la main depuis
        // l'administration (`source: 'manual'`).
        $setOnInsert: { source: "import" },
      },
      upsert: !options.filter,
    },
  };
}

/**
 * Remet dans l'index, d'après la base, les cartes ménagées par l'import.
 *
 * À appeler **après** les envois de l'import : Meilisearch traite les tâches
 * dans l'ordre, ce document-ci remplace donc celui que l'import a bâti depuis
 * la source. C'est le même document qu'écrit la fiche de carte de
 * l'administration.
 */
export async function reindexHandledCards(
  gameId: ObjectId,
  indexConfig: CardIndexConfig,
  handled: Map<string, StoredCardForImport>
): Promise<void> {
  const ids = [...handled.keys()];
  if (ids.length === 0) return;

  const index = meilisearch.index(indexConfig.name);
  for (let offset = 0; offset < ids.length; offset += READ_BATCH) {
    const cards = await getGameCardsForIndexing(gameId, ids.slice(offset, offset + READ_BATCH));
    await index.addDocuments(cards.map((card) => toSearchDocument(indexConfig, card)));
  }
}

/** Dit, à la fin de l'import, quelles cartes ont gardé des valeurs saisies à la main. */
export function logImportGuardReport(handled: Map<string, StoredCardForImport>, report: ImportGuardReport): void {
  if (handled.size === 0) return;

  console.info(
    `${handled.size} cartes ajoutées ou retouchées dans l'administration : leurs saisies sont conservées.`
  );
  if (report.kept.size > 0) {
    console.info(`${report.kept.size} d'entre elles diffèrent de la source sur ces champs (valeur de la base gardée) :`);
    for (const [id, fields] of report.kept) {
      console.info(`  ${id} : ${fields.join(", ")}`);
    }
  }
}

/**
 * Variantes de chaque carte pour les jeux dont la source publie les siennes :
 * voir `mergePrintings` (lib/cards/import-guard.ts). Signale les cartes qui
 * dépassent le plafond de l'application.
 */
export function withMergedPrintings<C extends { id: string; printings?: P[] }, P extends { id?: string }>(
  cards: C[],
  handled: Map<string, StoredCardForImport>,
  max: number
): C[] {
  return cards.map((card) => {
    const { printings, dropped } = mergePrintings(card.printings ?? [], handled.get(card.id), max);
    if (dropped > 0) {
      console.warn(`${card.id} : ${printings.length + dropped} variantes, les ${printings.length} premières sont conservées — l'application en accepte ${max}.`);
    }
    return { ...card, printings: printings.length > 0 ? printings : undefined };
  });
}
