import {readFileSync, writeFileSync} from "node:fs";
import path from "node:path";
import {dirname} from 'path';
import {fileURLToPath} from 'url';
import {ObjectId} from "mongodb";
import db from "../../../lib/mongodb.ts";
import meilisearch, {indexes} from "../../../lib/meilisearch.ts";
import {readCardTranslations, searchableTranslations, type CardTranslations} from "../../../lib/cards/translations.ts";
import type {CardPrinting} from "../../../lib/types/card.ts";
import type {AnyBulkWriteOperation, Document} from "mongodb";
import {importCardWrite, logImportGuardReport, newImportGuardReport, reindexHandledCards} from "../card-import.ts";
import type {StoredCardForImport} from "../../../lib/cards/import-guard.ts";
import {searchDocumentId} from "../../../lib/cards/import-search.ts";

const __dirname = dirname(fileURLToPath(import.meta.url));

export type Card = {
  id: string;
  imageUrl: string;
  /** Le verso : la face unité d'un leader. */
  backImageUrl?: string;
  lang: string;
  setCode: "string";
  collectorNumber: "string";
  name: "string";
  subtitle: "string";
  traits: string[];
  type: "string";
  arenas: string[];
  text: "string";
  price?: "string";
  foilPrice?: "string";
  /** Type de variante du site officiel (`Standard`, `Hyperspace`…). */
  variant: string | null;
  rarity: "string";
  cost: number;
  hp: number;
  power: number;
  token?: boolean;
};

/** Identifiant d'une carte : celui du document, tokens renumérotés à part. */
function cardId(setCode: string, collectorNumber: string | number, token?: boolean): string {
  return `${setCode}-${token ? `T${String(collectorNumber).padStart(2, '0')}` : collectorNumber}`;
}

/**
 * Ce qui désigne une carte d'une langue à l'autre.
 *
 * Ni son numéro seul — le site officiel renumérote les variantes, si bien que
 * « Je Suis Ton Père » est la 233 en standard et la 5 en hyperespace, numéro
 * que porte aussi une autre carte —, ni son identifiant, qui est propre à
 * chaque traduction. C'est le numéro **et** le type de variante qui la
 * retrouvent d'une langue à l'autre.
 */
function localeKey(setCode: string, collectorNumber: string | number, variant: string | null): string {
  return `${setCode}|${collectorNumber}|${variant ?? ''}`;
}

function variantTypeOf(cardRaw: any): string | null {
  return cardRaw.attributes.variantTypes?.data?.[0]?.attributes?.name ?? null;
}

const SWU_GAME_ID = new ObjectId('68f108675fdfb9c53ba3387d');

/**
 * Champs que la source peut ne plus publier pour une carte (verso perdu,
 * variante renommée…). Une carte ménagée est mise à jour sur place plutôt
 * que réécrite : ces champs en sont retirés quand ils manquent, sauf s'ils
 * ont été saisis à la main.
 */
const SWU_OPTIONAL_FIELDS = ['backImage', 'variant', 'englishName', 'subtitle', 'price', 'foilPrice', 'token', 'traits', 'arenas', 'text', 'cost', 'hp', 'power'] as const;

/**
 * Import du catalogue SWU depuis le site officiel (en français).
 *
 * L'import repartait autrefois d'une base et d'un index vides, et emportait
 * avec eux les cartes ajoutées à la main dans l'administration, les
 * variantes d'impression saisies et toutes les retouches. Désormais seules
 * les cartes jamais touchées sont effacées puis réécrites ; une carte ajoutée
 * ou retouchée est mise à jour sur place et garde ses saisies
 * (lib/cards/import-guard.ts), et l'index n'est plus vidé.
 */
export async function importCardDatabase() {
  console.info('Importing cards database...');

  const cardsRaw = await getCardsListFromOfficialWebSite();
  const englishNames = await getEnglishNames();

  const cards = cardsRaw.map((cardRaw) => {
    const id = cardId(cardRaw.setCode, cardRaw.collectorNumber, cardRaw.token);
    const englishName = englishNames.get(localeKey(cardRaw.setCode, cardRaw.collectorNumber, cardRaw.variant));

    return {
      id,
      image: cardRaw.imageUrl,
      // La face unité d'un leader, que la table de jeu montre une fois déployé.
      ...(cardRaw.backImageUrl ? { backImage: cardRaw.backImageUrl } : {}),
      lang: cardRaw.lang,
      setCode: cardRaw.setCode,
      collectorNumber: cardRaw.token ? `T${String(cardRaw.collectorNumber).padStart(2, '0')}` : String(cardRaw.collectorNumber),
      name: `${cardRaw.name}${cardRaw.subtitle ? `, ${cardRaw.subtitle}` : ''}`,
      // Le catalogue est importé en français ; le nom anglais est celui sous
      // lequel les places de marché vendent la carte (cf. docs/CARD_PRICES.md).
      ...(englishName ? { englishName } : {}),
      title: cardRaw.name,
      subtitle: cardRaw.subtitle,
      traits: cardRaw.traits,
      type: cardRaw.type,
      arenas: cardRaw.arenas,
      text: cardRaw.text,
      price: cardRaw.price,
      foilPrice: cardRaw.foilPrice,
      rarity: cardRaw.rarity,
      // Hyperspace, Showcase… : la fiche nomme ainsi les autres impressions de
      // la carte, que la source publie comme des cartes à part.
      ...(cardRaw.variant ? { variant: cardRaw.variant } : {}),
      cost: cardRaw.cost,
      hp: cardRaw.hp,
      power: cardRaw.power,
      token: cardRaw.token,
    };
  });

  const ids = new Set(cards.map((card) => card.id));

  // Le catalogue n'a pas d'identifiant unique : le site officiel renumérote
  // les variantes, si bien qu'un même `id` porte souvent plusieurs cartes
  // (standard et foil, hyperespace et standard, et parfois deux cartes
  // différentes). Une mise à jour par `id` les fondrait en une seule. Les
  // cartes jamais touchées dans l'administration sont donc toujours effacées
  // puis réécrites une par entrée de la source, comme avant ; seules les
  // cartes ajoutées ou retouchées à la main sont mises à jour sur place.
  const handledDocs = await db.collection('cards').find({
    gameId: SWU_GAME_ID,
    $or: [{ source: 'manual' }, { manuallyEditedAt: { $exists: true } }, { manualFields: { $exists: true } }],
  }).toArray();
  const handled = new Map(handledDocs.flatMap((doc) => typeof doc.id === 'string' ? [[doc.id, doc as StoredCardForImport] as const] : []));
  const report = newImportGuardReport();

  // Chaque carte ménagée reprend l'entrée de la source qui lui correspond :
  // même identifiant et même variante, et même image s'il y a plusieurs
  // candidates ; une carte seule sous son identifiant reprend l'entrée seule.
  const sourceCount = new Map<string, number>();
  for (const card of cards) sourceCount.set(card.id, (sourceCount.get(card.id) ?? 0) + 1);
  const pool = new Map<string, Document[]>();
  for (const doc of handledDocs) {
    if (typeof doc.id !== 'string') continue;
    pool.set(doc.id, [...(pool.get(doc.id) ?? []), doc]);
  }
  const matchOf = (card: (typeof cards)[number]): Document | undefined => {
    const candidates = pool.get(card.id) ?? [];
    const sameVariant = candidates.filter((doc) => (doc.variant ?? null) === (card.variant ?? null));
    const pick = sameVariant.find((doc) => doc.image === card.image)
      ?? (sameVariant.length === 1 ? sameVariant[0] : undefined)
      ?? (candidates.length === 1 && sourceCount.get(card.id) === 1 ? candidates[0] : undefined);
    if (pick) pool.set(card.id, candidates.filter((doc) => doc !== pick));
    return pick;
  };

  // Les traductions des cartes effacées sont remises sur la même carte, dans
  // la même langue.
  const storedTranslations = new Map<string, CardTranslations>();
  for (const doc of await db.collection('cards').find(
    { gameId: SWU_GAME_ID, translations: { $exists: true } },
    { projection: { _id: 0, id: 1, lang: 1, translations: 1 } }
  ).toArray()) {
    const translations = readCardTranslations(doc.translations);
    if (translations) storedTranslations.set(`${doc.id}:${doc.lang}`, translations);
  }

  const writes: AnyBulkWriteOperation<Document>[] = cards.map((card) => {
    const match = matchOf(card);
    if (match) {
      return importCardWrite(card, SWU_GAME_ID, new Map([[card.id, match as StoredCardForImport]]), report, {
        clearWhenMissing: SWU_OPTIONAL_FIELDS,
        filter: { _id: match._id },
      });
    }
    const fields = Object.fromEntries(Object.entries(card).filter(([, value]) => value !== undefined));
    const translations = storedTranslations.get(`${card.id}:${card.lang}`);
    return { insertOne: { document: { ...fields, ...(translations ? { translations } : {}), gameId: SWU_GAME_ID, source: 'import' } } };
  });

  // Effacées puis réécrites : les cartes jamais touchées.
  const untouched = { gameId: SWU_GAME_ID, source: { $ne: 'manual' }, manuallyEditedAt: { $exists: false }, manualFields: { $exists: false } };
  const removedIds = (await db.collection('cards').distinct('id', untouched)).filter((id) => !ids.has(id) && !handled.has(id));
  await db.collection('cards').deleteMany(untouched);

  const BATCH = 500;
  for (let offset = 0; offset < writes.length; offset += BATCH) {
    await db.collection('cards').bulkWrite(writes.slice(offset, offset + BATCH), { ordered: true });
    console.info(`Base : ${Math.min(offset + BATCH, writes.length)}/${writes.length}`);
  }

  // Ce que la source ignore et que la base garde — traductions et variantes
  // saisies dans l'administration — est remis dans le document de recherche,
  // qui est réécrit en entier.
  const extras = new Map<string, { translations?: CardTranslations; printings?: CardPrinting[] }>();
  for (const doc of await db.collection('cards').find(
    { gameId: SWU_GAME_ID, $or: [{ translations: { $exists: true } }, { 'printings.0': { $exists: true } }] },
    { projection: { _id: 0, id: 1, translations: 1, printings: 1 } }
  ).toArray()) {
    if (typeof doc.id !== 'string') continue;
    extras.set(doc.id, {
      translations: readCardTranslations(doc.translations),
      printings: Array.isArray(doc.printings) && doc.printings.length > 0 ? doc.printings as CardPrinting[] : undefined,
    });
  }

  const cardsIndex = meilisearch.index(indexes.swu.name);
  for (let offset = 0; offset < cards.length; offset += 1000) {
    await cardsIndex.addDocuments(cards.slice(offset, offset + 1000).map((card) => {
      const extra = extras.get(card.id);
      const translations = searchableTranslations(extra?.translations);
      return {
        ...card,
        ...(translations ? { translations } : {}),
        ...(extra?.printings ? { printings: extra.printings } : {}),
      };
    }));
    console.info(`Index : ${Math.min(offset + 1000, cards.length)}/${cards.length}`);
  }
  // Après les envois ci-dessus : le document des cartes ménagées est refait
  // d'après la base, pas d'après la source.
  await reindexHandledCards(SWU_GAME_ID, indexes.swu, handled);
  logImportGuardReport(handled, report);

  // Cartes que la source ne publie plus : retirées de l'index comme de la base.
  if (removedIds.length > 0) {
    await cardsIndex.deleteDocuments(removedIds.map(searchDocumentId));
    console.info(`${removedIds.length} cartes ne sont plus publiées par la source et ont été retirées : ${removedIds.join(', ')}`);
  }
  const orphans = [...pool.values()].flat();
  if (orphans.length > 0) {
    console.info(`${orphans.length} cartes ajoutées ou retouchées à la main n'ont pas d'entrée dans la source, elles sont gardées telles quelles : ${orphans.map((doc) => doc.id).join(', ')}`);
  }

  console.info('Cards database imported!')
}

/**
 * Nom anglais de chaque carte, par extension, numéro et type de variante.
 *
 * Le catalogue est importé en français : les cartes n'ont alors que leur nom
 * français, alors que les places de marché — Cardmarket, cf.
 * docs/CARD_PRICES.md — nomment leurs produits en anglais. Le site officiel
 * rend la même liste dans les deux langues, carte pour carte : il suffit de la
 * relire en anglais et de rattacher chaque nom à sa carte.
 *
 * Un échec ici n'arrête pas l'import du catalogue : les cartes sont écrites
 * sans nom anglais, seuls les prix en pâtissent.
 */
async function getEnglishNames(): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  let expected = 0;

  try {
    for (let page = 1; ; page++) {
      console.info(`Fetching english card names page ${page}...`);
      const json = await fetchCardListPage('en', page);

      expected = json.meta.pagination.total ?? expected;

      for (const card of json.data) {
        const { title, subtitle, cardNumber, expansion } = card.attributes;
        const setCode = expansion?.data?.attributes?.code;

        if (!setCode || !title) {
          continue;
        }

        names.set(
          localeKey(setCode, cardNumber, variantTypeOf(card)),
          `${title}${subtitle ? `, ${subtitle}` : ''}`
        );
      }

      if (json.meta.pagination.page >= json.meta.pagination.pageCount || json.data.length === 0) {
        break;
      }
    }

    console.info(`${names.size} english card names.`);
  } catch (error) {
    // Ce qui a été récupéré reste utilisable : les cartes des pages manquantes
    // seront simplement importées sans nom anglais, et n'auront pas de prix.
    console.error(`Failed to fetch english card names (${names.size}/${expected} fetched):`, error);
  }

  return names;
}

/**
 * Une page de la liste des cartes du site officiel. Il répond ponctuellement
 * en 502 sur les quatre-vingt-dix pages d'un import : un échec isolé ne doit
 * pas priver tout le catalogue de ses noms anglais.
 */
async function fetchCardListPage(locale: string, page: number, attempt = 1): Promise<any> {
  const MAX_ATTEMPTS = 4;

  try {
    const response = await fetch(
      `https://admin.starwarsunlimited.com/api/card-list?locale=${locale}&pagination[page]=${page}&pagination[pageSize]=100`
    );

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} on page ${page}`);
    }

    return await response.json();
  } catch (error) {
    if (attempt >= MAX_ATTEMPTS) {
      throw error;
    }
    await new Promise((resolve) => setTimeout(resolve, 2000 * attempt));
    return fetchCardListPage(locale, page, attempt + 1);
  }
}

async function getCardsListFromFile(): Promise<Card[]> {
  const cardsRaw: any[] = JSON.parse(readFileSync(path.join(__dirname, './cards.json')).toString());

  return cardsRaw.map(cardRaw => ({
    id: cardRaw.id,
    name: cardRaw.attributes.title,
    subtitle: cardRaw.attributes.subtitle,
    setCode: cardRaw.attributes.expansion.data.attributes.code,
    lang: cardRaw.attributes.locale,
    text: cardRaw.attributes.text,
    power: cardRaw.attributes.power,
    hp: cardRaw.attributes.hp,
    cost: cardRaw.attributes.cost,
    type: cardRaw.attributes.type.data.attributes.value,
    traits: cardRaw.attributes.traits.data.map((trait: any) => trait.attributes.name),
    arenas: cardRaw.attributes.arenas.data.map((arena: any) => arena.attributes.name),
    rarity: cardRaw.attributes.rarity.data.attributes.englishName,
    imageUrl: cardRaw.attributes.artFront.data?.attributes.url,
    backImageUrl: cardRaw.attributes.artBack?.data?.attributes.url,
    collectorNumber: cardRaw.attributes.cardNumber,
    variant: variantTypeOf(cardRaw),
    token: cardRaw.attributes.type.data.attributes.value === 'Token',
  }))
}

async function getCardsListFromOfficialWebSite(): Promise<Card[]> {
  const cards = [];

  let page = 1;

  while (true) {
    console.info(`Fetching cards database page ${page}...`);
    const cardsResult = await fetch(`https://admin.starwarsunlimited.com/api/card-list?locale=fr&pagination[page]=${page}&pagination[pageSize]=100`);

    if (!cardsResult.ok) {
      console.error('Failed to fetch cards database');
      console.error(await cardsResult.text());
      throw new Error('Failed to fetch cards database');
    }

    const json = await cardsResult.json();

    cards.push(...json.data);

    if (json.meta.pagination.page >= json.meta.pagination.pageCount || json.data.length === 0) {
      break;
    }

    page++;
  }

  writeFileSync(path.join(__dirname, './cards.json'), JSON.stringify(cards));



  return cards.map(cardRaw => ({
    id: cardRaw.id,
    name: cardRaw.attributes.title,
    subtitle: cardRaw.attributes.subtitle,
    setCode: cardRaw.attributes.expansion.data.attributes.code,
    lang: cardRaw.attributes.locale,
    text: cardRaw.attributes.text,
    power: cardRaw.attributes.power,
    hp: cardRaw.attributes.hp,
    cost: cardRaw.attributes.cost,
    type: cardRaw.attributes.type.data.attributes.value,
    traits: cardRaw.attributes.traits.data.map((trait: any) => trait.attributes.name),
    arenas: cardRaw.attributes.arenas.data.map((arena: any) => arena.attributes.name),
    rarity: cardRaw.attributes.rarity.data.attributes.englishName,
    imageUrl: cardRaw.attributes.artFront.data?.attributes.url,
    backImageUrl: cardRaw.attributes.artBack?.data?.attributes.url,
    collectorNumber: cardRaw.attributes.cardNumber,
    variant: variantTypeOf(cardRaw),
    token: cardRaw.attributes.type.data.attributes.value === 'Token',
  }))
}

importCardDatabase().then(() => {
  process.exit(0);
});