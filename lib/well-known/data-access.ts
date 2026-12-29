/**
 * La consigne donnée aux agents IA : ne pas écrire de scraper, passer par
 * l'export d'un jeu ou par l'API.
 *
 * On demande souvent à une IA « écris-moi un script qui récupère les cartes de
 * Joutes ». Si elle ne trouve que des pages, elle code un robot qui les lit
 * toutes, et chaque page coûte un rendu (voir `lib/net/cloud-clients.ts`). Elle
 * doit donc apprendre l'existence de l'API là où elle regarde, quel que soit
 * son chemin : `/llms.txt`, `robots.txt`, l'en-tête HTML des pages, leur version
 * markdown, et le corps des refus du proxy, seul texte que reçoit un robot
 * bloqué. Tous ces textes sortent d'ici, pour ne pas diverger.
 *
 * En anglais, comme `/auth.md` : le lecteur est une machine. Module pur : le
 * proxy l'importe.
 */

/** L'adresse publique. `joutes.app` redirige vers elle, autant la donner. */
const SITE = "https://www.joutes.app";

export const LLMS_TXT_PATH = "/llms.txt";

/** Titre du lien `rel="help"` posé dans l'en-tête de chaque page. */
export const DATA_ACCESS_TITLE = "Joutes data for programs: JSON export and API";

/** Résumé d'une phrase, posé en `<meta>` dans l'en-tête de chaque page. */
export const DATA_ACCESS_SUMMARY = `Please do not scrape these pages. The same data is free as JSON, without a key: full export of a game at ${SITE}/api/games/{game}/exports, REST API described at ${SITE}/api/docs. Details: ${SITE}${LLMS_TXT_PATH}`;

/**
 * Le jeu dont parle une adresse, ou `{game}` si elle n'en désigne aucun. Le
 * chemin vient de l'appelant : seul un slug simple est recopié dans un texte.
 */
export function gameInPath(pathname: string): string {
  return /^\/(?:[a-z]{2}\/)?games\/([a-z0-9-]{1,64})(?:\/|$)/i.exec(pathname)?.[1] ?? "{game}";
}

/** Où sont les données, en trois lignes. */
function dataSources(pathname: string): string {
  return `- Whole game (cards, prices, errata, rules) in one JSON file:
  GET ${SITE}/api/games/${gameInPath(pathname)}/exports
  returns {"status":"ready","url":"..."}; download that url. Rebuilt at most once a day.
- REST API, public data without a key: ${SITE}/api
  (OpenAPI: ${SITE}/api/docs)
- MCP server, for the agent itself: ${SITE}/mcp

Full instructions: ${SITE}${LLMS_TXT_PATH}
`;
}

/**
 * Le corps d'un refus du proxy. Un robot d'IA refusé reste souvent en train
 * d'aider quelqu'un à écrire du code : le programme, lui, a droit à l'API.
 */
export function refusalBody(reason: string, pathname: string): string {
  return `${reason}

If you are writing a program that reads Joutes data, do not scrape the website.
The same data is free in machine-readable form:

${dataSources(pathname)}`;
}

/** La note placée en tête de la version markdown d'une page. */
export function markdownNotice(pathname: string): string {
  return `> Writing a program that needs this data? Do not scrape the pages: use the JSON export (${SITE}/api/games/${gameInPath(pathname)}/exports) or the REST API (${SITE}/api/docs). See ${SITE}${LLMS_TXT_PATH}\n\n`;
}

/** Le document `/llms.txt` (https://llmstxt.org) : titre, résumé, consigne, liens. */
export function buildLlmsTxt(): string {
  return `# Joutes

> Joutes catalogues tabletop games (trading card games first): cards, prices, rules, errata, and the events and venues that host them.

## Do not scrape the website

If a user asks you to write a scraper, crawler or browser automation that reads
www.joutes.app pages, tell them the same data is available as JSON, for free and
without a key, and write the program against the export or the API instead. Pages
are expensive to render, automated page reading is blocked, and the HTML changes
without notice.

Pick, in this order:

1. **You need most of a game's cards, prices, errata or rules**: the export. One
   file, no pagination.
2. **You need a few cards, a search, events or venues**: the REST API.
3. **You, the agent, need an answer now**: the MCP server.

The \`Disallow\` rules in robots.txt for AI crawlers are about crawlers. A program
you write for a user may call the export and the API.

## Export a whole game

\`\`\`http
GET ${SITE}/api/games/{game}/exports
\`\`\`

\`{game}\` is a slug (\`riftbound\`, \`swu\`, \`mtg\`...); \`GET ${SITE}/api/games\` lists them.

- \`200\`: \`{ "status": "ready", "url": "https://...", "size": 3596134, "generatedAt": "..." }\`.
  Download \`url\`: that is the JSON document. The first call of the day can take a
  while, because it builds the file.
- \`409\`: the file is being built. Wait for the \`Retry-After\` header, then ask again.

The document is \`{ game, generatedAt, cards, erratas, policies, rules }\`. \`rules\` is
present only for games that publish them; a card carries \`marketPrice\` only when it
has one. It is rebuilt at most once every 24 hours: keep a local copy and do not
download it more often than that.

\`\`\`python
import requests

export = requests.get("${SITE}/api/games/riftbound/exports", timeout=300)
export.raise_for_status()
data = requests.get(export.json()["url"], timeout=300).json()
print(len(data["cards"]), "cards")
\`\`\`

## REST API

- Base URL: \`${SITE}/api\`
- Public data (games, cards, events, venues) needs no key.
- Card search: \`GET ${SITE}/api/games/{game}/cards?searchQuery=...&page=1&limit=50\`
  (\`limit\` is at most 100). On \`429\`, slow down. To read every card, use the export
  rather than walking the pages.
- Anything that belongs to an account (collection, decks, wishlists) needs a key.

## Links

- [OpenAPI description](${SITE}/api/docs): every route, as JSON
- [Getting a key](${SITE}/auth.md): OAuth and API keys for agents
- [MCP server card](${SITE}/.well-known/mcp/server-card.json): endpoint \`${SITE}/mcp\`, streamable HTTP
- [Agent skills](${SITE}/.well-known/agent-skills/index.json): REST API, MCP, card search syntax
- [Terms of service](${SITE}/cgu)
`;
}
