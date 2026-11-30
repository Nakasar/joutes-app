#!/usr/bin/env node
/*
  Recopie le décodeur de codes-barres (zxing-wasm) dans public/vendor/.

  Le scanner de produits retombe sur zxing quand le navigateur n'a pas de
  BarcodeDetector (Firefox, Safari, Chrome sur Windows). Sans réglage, zxing
  irait chercher son .wasm sur jsDelivr : le site le sert lui-même, dans la
  version exacte du paquet installé.

  Lancé avant `next dev` et `next build` (predev, prebuild). Le fichier copié
  est hors de git.
*/
import {copyFile, mkdir} from "node:fs/promises";
import {createRequire} from "node:module";
import path from "node:path";
import {fileURLToPath} from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
// zxing-wasm tel que barcode-detector le voit : c'est sa version qui compte.
const require = createRequire(path.join(root, "node_modules/barcode-detector/package.json"));
const source = require.resolve("zxing-wasm/reader/zxing_reader.wasm");
const target = path.join(root, "public/vendor/zxing_reader.wasm");

await mkdir(path.dirname(target), {recursive: true});
await copyFile(source, target);
console.log(`décodeur de codes-barres : ${path.relative(root, source)} → public/vendor/`);
