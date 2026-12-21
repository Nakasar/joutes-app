import { it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../../app/[locale]/(app)/admin/", import.meta.url).pathname;

/**
 * Next envoie le contenu d'une page même quand son layout redirige : la porte du
 * layout ne suffit pas, chaque page vérifie elle-même.
 */
it("chaque page d'administration vérifie les droits elle-même", () => {
  const pages = readdirSync(decodeURIComponent(ROOT), { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("page.tsx"));
  assert.ok(pages.length > 20);
  const open = pages.filter((file) => {
    const source = readFileSync(join(decodeURIComponent(ROOT), file), "utf8");
    // Une page sans données côté serveur n'a rien à cacher ; ses actions se gardent seules.
    return !source.startsWith('"use client"') && !/await (requireAdmin|checkAdmin|requirePermission)\(/.test(source);
  });
  assert.deepEqual(open, []);
});
