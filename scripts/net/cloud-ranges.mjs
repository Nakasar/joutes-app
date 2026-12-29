// Plages d'adresses des centres de données cloud — `npm run net:cloud-ranges`.
//
// Refait `lib/net/cloud-ranges.json`, que le proxy lit pour reconnaître une
// page demandée depuis un serveur cloud (`lib/net/cloud-clients.ts`). Les
// fournisseurs publient leurs plages ; elles bougent peu, une mise à jour par
// trimestre suffit.
//
// - Google Cloud : `cloud.json` (les adresses louées aux clients). Googlebot et
//   les autres robots de Google sont dans d'autres listes (`googlebot.json`…),
//   ils ne sont donc pas concernés.
// - AWS : le seul service EC2 (les machines louées). CloudFront, S3, les
//   passerelles WorkSpaces (des postes de travail de vraies personnes) et le
//   reste n'en font pas partie.
// - Oracle Cloud : les plages marquées `OCI` (les machines louées). Celles du
//   stockage d'objets et du réseau de services d'Oracle n'en font pas partie.
//
// Refait aussi `lib/net/gtt-ranges.json` : les plages annoncées par l'opérateur
// GTT (AS3257, relevé de RIPEstat), dont le proxy ne refuse que les adresses
// américaines (`isGttAddress`). Elles sont à part parce que GTT n'est pas un
// centre de données : il a aussi de vrais abonnés.
//
// Les plages contiguës sont fusionnées : le fichier reste petit et la recherche
// rapide.

import fs from "node:fs";
import path from "node:path";

const SOURCES = {
  gcp: "https://www.gstatic.com/ipranges/cloud.json",
  aws: "https://ip-ranges.amazonaws.com/ip-ranges.json",
  oci: "https://docs.oracle.com/en-us/iaas/tools/public_ip_ranges.json",
};

const GTT_SOURCE = "https://stat.ripe.net/data/announced-prefixes/data.json?resource=AS3257";

const NET = path.join(import.meta.dirname, "..", "..", "lib", "net");

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} : ${response.status}`);
  return response.json();
}

/** Une plage CIDR en bornes entières (BigInt), IPv4 ou IPv6. */
function bounds(cidr) {
  const [address, bitsText] = cidr.split("/");
  const v6 = address.includes(":");
  const width = v6 ? 128 : 32;
  const bits = Number(bitsText);
  let value = 0n;
  if (v6) {
    const [head, tail] = address.split("::");
    const left = head ? head.split(":") : [];
    const right = tail !== undefined && tail ? tail.split(":") : [];
    const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
    for (const group of groups) value = (value << 16n) + BigInt(parseInt(group || "0", 16));
  } else {
    for (const part of address.split(".")) value = (value << 8n) + BigInt(Number(part));
  }
  const host = (1n << BigInt(width - bits)) - 1n;
  const start = value & ~host & ((1n << BigInt(width)) - 1n);
  return { v6, start, end: start | host };
}

/** Trie et fusionne les plages qui se touchent ou se recouvrent. */
function merge(ranges) {
  const sorted = ranges.sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  const out = [];
  for (const range of sorted) {
    const last = out[out.length - 1];
    if (last && range.start <= last.end + 1n) {
      if (range.end > last.end) last.end = range.end;
    } else {
      out.push({ ...range });
    }
  }
  return out;
}

/** Écrit un fichier de plages, en bornes hexadécimales lisibles par `BigInt("0x…")`. */
function write(name, sources, cidrs) {
  const all = cidrs.map(bounds);
  const hex = (ranges) => ranges.map((r) => [r.start.toString(16), r.end.toString(16)]);
  const document = {
    generatedAt: new Date().toISOString().slice(0, 10),
    sources,
    v4: hex(merge(all.filter((r) => !r.v6))),
    v6: hex(merge(all.filter((r) => r.v6))),
  };
  const out = path.join(NET, name);
  fs.writeFileSync(out, JSON.stringify(document) + "\n");
  console.log(`${path.relative(process.cwd(), out)} : ${document.v4.length} plages IPv4, ${document.v6.length} plages IPv6.`);
}

const [gcp, aws, oci, gtt] = await Promise.all([
  json(SOURCES.gcp),
  json(SOURCES.aws),
  json(SOURCES.oci),
  json(GTT_SOURCE),
]);

write("cloud-ranges.json", Object.values(SOURCES), [
  ...gcp.prefixes.flatMap((p) => [p.ipv4Prefix, p.ipv6Prefix].filter(Boolean)),
  ...aws.prefixes.filter((p) => p.service === "EC2").map((p) => p.ip_prefix),
  ...aws.ipv6_prefixes.filter((p) => p.service === "EC2").map((p) => p.ipv6_prefix),
  ...oci.regions.flatMap((r) => r.cidrs.filter((c) => c.tags.includes("OCI")).map((c) => c.cidr)),
]);

// Une réponse vide de RIPEstat effacerait la règle sans bruit.
const gttPrefixes = gtt.data.prefixes.map((p) => p.prefix);
if (gttPrefixes.length === 0) throw new Error(`${GTT_SOURCE} : aucune plage`);
write("gtt-ranges.json", [GTT_SOURCE], gttPrefixes);
