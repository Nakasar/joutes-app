import assert from "node:assert/strict";
import { test } from "node:test";

import { addressValue, isCloudAddress, isCloudScraper, isGttAddress, requestAddress, requestCountry } from "./cloud-clients.ts";

/**
 * Faux navigateurs hébergés dans le cloud (`cloud-clients.ts`).
 *
 * Exécution : `npm run test`. Les adresses viennent des listes publiées par
 * Google Cloud, AWS et Oracle Cloud (décembre 2026) ; si une mise à jour de
 * `cloud-ranges.json` en retire une, la remplacer par une adresse encore listée.
 */

const CHROME = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36";
const SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";

const GCP = ["34.34.1.1", "35.204.10.10"];
const AWS_EC2 = ["3.120.0.5", "2600:1f18::1"];
/** Oracle Cloud : Monterrey, Francfort. */
const OCI = ["40.233.0.5", "130.61.10.10"];
/** Googlebot, un FAI français (IPv4, IPv6), le DNS de Google, CloudFront. */
const OUTSIDE = ["66.249.66.1", "90.12.34.56", "2a01:cb00::1", "8.8.8.8", "13.32.0.1"];

test("les adresses des centres de données sont reconnues", () => {
  for (const address of [...GCP, ...AWS_EC2, ...OCI]) assert.equal(isCloudAddress(address), true, address);
  for (const address of OUTSIDE) assert.equal(isCloudAddress(address), false, address);
});

test("les formes d'adresse se lisent, les adresses invalides non", () => {
  assert.equal(isCloudAddress("::ffff:34.34.1.1"), true);
  assert.equal(isCloudAddress("[2600:1f18::1]"), true);
  assert.equal(isCloudAddress("2600:1f18:0:0:0:0:0:1"), true);
  for (const address of ["", "unknown", "999.1.1.1", "1.2.3", "2600::1f18::1", "gggg::1", null]) {
    assert.equal(isCloudAddress(address), false, String(address));
  }
  assert.deepEqual(addressValue("1.2.3.4"), { v6: false, value: 0x01020304n });
});

test("un faux navigateur cloud est refusé sur les pages", () => {
  for (const address of [...GCP, ...AWS_EC2]) {
    assert.equal(isCloudScraper("/en/games/riftbound/cards/OGN-001", CHROME, address), true, address);
    assert.equal(isCloudScraper("/fr", SAFARI, address), true, address);
    assert.equal(isCloudScraper("/en/games/swu/cards/SEC-786", null, address), true, address);
  }
});

test("un lecteur hors du cloud passe", () => {
  for (const address of OUTSIDE) {
    assert.equal(isCloudScraper("/en/games/riftbound/cards/OGN-001", CHROME, address), false, address);
  }
  assert.equal(isCloudScraper("/en", CHROME, null), false);
});

test("les robots qui se nomment ne sont pas concernés, même depuis le cloud", () => {
  for (const agent of [
    "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
    "Slackbot-LinkExpanding 1.0 (+https://api.slack.com/robots)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)",
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; OAI-SearchBot/1.3; +https://openai.com/searchbot)",
    "Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)",
    "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse",
    "TelegramBot (like TwitterBot)",
    "WhatsApp/2.23.20.0",
    "vercel-screenshot/1.0",
  ]) {
    assert.equal(isCloudScraper("/en/games/riftbound/cards/OGN-001", agent, GCP[0]), false, agent);
  }
});

test("l'API, le MCP et les fichiers pour machines restent ouverts", () => {
  for (const path of [
    "/api/games/riftbound/cards",
    "/api/games/riftbound/exports",
    "/mcp",
    "/.well-known/oauth-authorization-server",
    "/robots.txt",
    "/sitemap.xml",
    "/en/games/riftbound/cards/OGN-001.md",
  ]) {
    assert.equal(isCloudScraper(path, CHROME, GCP[0]), false, path);
  }
});

test("l'adresse est la première de la chaîne transmise par Vercel", () => {
  assert.equal(requestAddress(new Headers({ "x-vercel-forwarded-for": "34.34.1.1, 10.0.0.1" })), "34.34.1.1");
  assert.equal(requestAddress(new Headers({ "x-forwarded-for": "90.12.34.56" })), "90.12.34.56");
  assert.equal(requestAddress(new Headers({ "x-real-ip": "3.120.0.5" })), "3.120.0.5");
  assert.equal(requestAddress(new Headers()), null);
});

/** GTT : deux plages annoncées par l'AS3257 (IPv4, IPv6). */
const GTT = ["8.35.16.10", "2001:668::1"];

test("les adresses américaines de GTT sont refusées sur les pages, pas les autres", () => {
  const page = "/en/games/swu/cards/SEC-786";
  for (const address of GTT) {
    assert.equal(isGttAddress(address, "US"), true, address);
    assert.equal(isCloudScraper(page, CHROME, address, "US"), true, address);
    // Un abonné européen, ou un pays inconnu, passe.
    for (const country of ["FR", "GB", "", null]) {
      assert.equal(isCloudScraper(page, CHROME, address, country), false, `${address} ${country}`);
    }
    assert.equal(isCloudScraper("/api/games/swu/cards", CHROME, address, "US"), false, address);
    assert.equal(isCloudScraper(page, "Mozilla/5.0 (compatible; Discordbot/2.0)", address, "US"), false, address);
  }
  for (const address of OUTSIDE) assert.equal(isCloudScraper(page, CHROME, address, "US"), false, address);
});

test("le pays est celui transmis par Vercel", () => {
  assert.equal(requestCountry(new Headers({ "x-vercel-ip-country": "US" })), "US");
  assert.equal(requestCountry(new Headers()), null);
});
