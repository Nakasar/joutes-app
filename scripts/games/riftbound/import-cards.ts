import {readFile, writeFile} from "node:fs/promises";
import path from "node:path";
import db from "../../../lib/mongodb.ts";
import {ObjectId} from "mongodb";
import {dirname} from 'path';
import {fileURLToPath} from 'url';
import meilisearch, {indexes} from "../../../lib/meilisearch.ts";
import {importedCardSearchDocument} from "../../../lib/cards/import-search.ts";
import {readCardTranslations, type CardTranslations} from "../../../lib/cards/translations.ts";
import type {CardPrinting} from "../../../lib/types/card.ts";
import {riftboundCardName} from "../../../lib/cards/riftbound-name.ts";
import {applyRiftboundCorrection} from "../../../lib/cards/riftbound-corrections.ts";
import {
  importCardWrite,
  logImportGuardReport,
  newImportGuardReport,
  readHandledCards,
  reindexHandledCards,
} from "../card-import.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));

const RIFTBOUND_GAME_ID = new ObjectId('69009afea722eab4fa0e55c4');

type WebSiteValue = { label: string; value?: { id: string | number; label: string } };
type WebSiteValues = { label: string; values?: { id: string; label: string }[] };

type WebSiteCard = {
  publicCode: string;
  name: string;
  /** Titre d'une unité championne, champion lié d'une carte signature… voir `riftboundCardName`. */
  subtitle?: string | null;
  text?: { label: string; richText: { type: string; body: string } };
  cardType: { label: string; superType: { id: string; label: string }[]; type: { id: string; label: string }[] }
  cardImage: { url: string };
  tags?: { tags: string[] };
  rarity?: WebSiteValue;
  energy?: WebSiteValue;
  power?: WebSiteValue;
  might?: WebSiteValue;
  domain?: WebSiteValues;
  illustrator?: WebSiteValues;
};

/** `{ value: { id: 3, label: "3" } }` -> 3, en ignorant les valeurs non numériques. */
function numericValue(field?: WebSiteValue): number | undefined {
  const raw = field?.value?.id ?? field?.value?.label;
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  const parsed = Number(raw);
  return Number.isNaN(parsed) ? undefined : parsed;
}

/**
 * Les champs de bataille sont les seules cartes de Riftbound imprimées dans le
 * sens de la largeur : leur illustration est plus large que haute, et
 * l'application l'affiche pivotée d'un quart de tour. Les autres types n'ont
 * pas de sens d'impression à déclarer — l'absence de la propriété vaut
 * `portrait`.
 */
const LANDSCAPE_TYPE = 'Battlefield';

function orientationOf(types: (string | undefined)[]): 'landscape' | undefined {
  return types.includes(LANDSCAPE_TYPE) ? 'landscape' : undefined;
}

/** `{ values: [{ label: "Chaos" }] }` -> ["Chaos"], `undefined` si la liste est vide. */
function labels(field?: WebSiteValues): string[] | undefined {
  const values = field?.values?.map((value) => value.label).filter(Boolean);
  return values && values.length > 0 ? values : undefined;
}

async function fetchCardsFromWebsite(): Promise<WebSiteCard[]> {
  const res = await fetch('https://riftbound.leagueoflegends.com/en-us/card-gallery/#card-gallery--unl-132-219');

  const html = await res.text();

  const propsRegex = /<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/;
  const match = html.match(propsRegex);

  if (match) {
    const json = match[1];

    const data = JSON.parse(json);

    const cards = data.props.pageProps.page.blades[2].cards.items;

    await writeFile(path.join(__dirname, 'cards.json'), JSON.stringify(cards));

    return cards;
  }

  throw new Error("No cards found on website.");
}

async function getCardsFromJson(): Promise<WebSiteCard[]> {
  const cards = readFile(path.join(__dirname, 'cards.json'), 'utf-8');

  return JSON.parse(await cards);
}

/**
 * Ce que l'administration a saisi pour ces cartes, par identifiant : variantes
 * d'impression et traductions.
 *
 * Rien de cela n'existe chez la source : la base le garde d'un import à
 * l'autre (on n'y écrit que les champs importés), il faut le relire pour le
 * remettre dans le document de recherche, qui est réécrit en entier.
 */
async function readStoredExtras(ids: string[]): Promise<Map<string, { printings?: CardPrinting[]; translations?: CardTranslations }>> {
  const docs = await db.collection('cards')
    .find({ gameId: RIFTBOUND_GAME_ID, id: { $in: ids } }, { projection: { _id: 0, id: 1, printings: 1, translations: 1 } })
    .toArray();

  return new Map(
    docs.flatMap((doc) => {
      if (typeof doc.id !== 'string') return [];
      const printings = Array.isArray(doc.printings) && doc.printings.length > 0 ? doc.printings as CardPrinting[] : undefined;
      const translations = readCardTranslations(doc.translations);
      return printings || translations ? [[doc.id, { printings, translations }] as const] : [];
    })
  );
}

async function main() {
  const cardsRaw = await fetchCardsFromWebsite();

  const cards = cardsRaw.map(card => {
    const codeRegex = /(?<set>[A-Z]{3})-(?<cn>[A-Z0-9]{3}[a*]?)(?:\/[0-9]{3})?/;

    const match = card.publicCode.match(codeRegex);

    if (!match) {
      throw new Error(`Invalid card code: ${card.publicCode}`);
    }

    const types = card.cardType.type?.map((type) => type.label).filter(Boolean);

    // Type et domaine faux ou vides dans la galerie : voir riftbound-corrections.ts.
    return applyRiftboundCorrection({
      id: `${match.groups?.set}${match.groups?.cn}`,
      name: riftboundCardName(card),
      type: card.cardType.type[0]?.label,
      types,
      orientation: orientationOf(types ?? []),
      tags: card.tags?.tags,
      superType: card.cardType.superType?.[0]?.label,
      isToken: card.cardType.superType?.[0]?.label === 'Token',
      rarity: card.rarity?.value?.label,
      foil: ['Epic', 'Rare', 'Showcase'].includes(card.rarity?.value?.label ?? ''),
      domain: labels(card.domain),
      illustrator: labels(card.illustrator),
      energy: numericValue(card.energy),
      power: numericValue(card.power),
      might: numericValue(card.might),
      image: card.cardImage?.url,
      text: card.text?.richText.body.replaceAll('<p>', '').replaceAll('</p>', '').replaceAll('<br />', '\n'),
      setCode: match.groups?.set,
      collectorNumber: match.groups?.cn,
      lang: 'en',
      gameId: RIFTBOUND_GAME_ID,
    });
  });

  // La base d'abord : c'est elle qui fait foi, et c'est en la relisant qu'on
  // retrouve ce que la source ignore (les variantes d'impression).
  //
  // Une carte ajoutée ou retouchée dans l'administration garde ses saisies :
  // voir lib/cards/import-guard.ts.
  const handled = await readHandledCards(RIFTBOUND_GAME_ID, cards.map((card) => card.id));
  const report = newImportGuardReport();
  const BATCH = 500;
  for (let offset = 0; offset < cards.length; offset += BATCH) {
    await db.collection('cards').bulkWrite(
      cards.slice(offset, offset + BATCH).map((card) => importCardWrite(card, RIFTBOUND_GAME_ID, handled, report)),
      { ordered: false }
    );
  }

  const stored = await readStoredExtras(cards.map((card) => card.id));

  // L'index n'est **pas** vidé : il porte aussi les cartes ajoutées à la main
  // depuis l'administration, que la source ne republiera jamais. Chaque carte
  // importée est réécrite par son identifiant, les autres sont laissées en
  // place.
  const cardsIndex = meilisearch.index(indexes.riftbound.name);
  await cardsIndex.addDocuments(
    cards.map((card) => importedCardSearchDocument(card, stored.get(card.id)?.printings, stored.get(card.id)?.translations))
  );
  // Après l'envoi ci-dessus : le document des cartes ménagées est refait
  // d'après la base, pas d'après la source.
  await reindexHandledCards(RIFTBOUND_GAME_ID, indexes.riftbound, handled);

  logImportGuardReport(handled, report);
}

main().then(() => {
  process.exit(0);
}).catch(err => {
  console.error(err);
  process.exit(1);
});