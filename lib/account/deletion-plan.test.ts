import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { DELETED_COLLECTIONS, deletedAccountEmail, HANDLED_COLLECTIONS, KEPT_COLLECTIONS, pickOrganizer, pickSuccessor } from "./deletion-plan";

/**
 * Le garde-fou de la suppression de compte : une collection que le code nomme
 * et que le plan ignore est une donnée personnelle qui survivrait à son
 * propriétaire.
 */
function* sources(directory: string): Generator<string> {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* sources(path);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.") && !entry.name.includes(".generated.")) yield path;
  }
}

/** Des noms que la recherche ramasse sans que ce soient des collections. */
const NOT_COLLECTIONS = new Set(["riftbound"]);

function namedCollections(): Set<string> {
  const names = new Set<string>();
  for (const root of ["app", "lib"]) {
    for (const path of sources(root)) {
      const source = readFileSync(path, "utf8");
      for (const pattern of [
        /\.collection(?:<[^()]*?>)?\(\s*["']([^"']+)["']/g,
        /\b[A-Z_]*COLLECTIONS?[A-Z_]*\s*=\s*["']([^"']+)["']/g,
        /^\s*collection: ["']([^"']+)["']/gm,
        /^const [A-Z_]+ = ["']((?:tournament|library|character|sheet|campaign|journal)-[a-z-]+)["'];/gm,
      ]) {
        for (const match of source.matchAll(pattern)) {
          // Les libellés d'interface ont des espaces ou une majuscule, pas les collections.
          if (/^[a-z][A-Za-z_-]*$/.test(match[1])) names.add(match[1]);
        }
      }
    }
  }
  for (const name of NOT_COLLECTIONS) names.delete(name);
  return names;
}

describe("le plan de suppression d'un compte", () => {
  const planned = [...Object.keys(DELETED_COLLECTIONS), ...HANDLED_COLLECTIONS, ...Object.keys(KEPT_COLLECTIONS)];

  it("range chaque collection du code", () => {
    const missing = [...namedCollections()].filter((name) => !planned.includes(name)).sort();
    assert.deepEqual(missing, [], "À ranger dans lib/account/deletion-plan.ts");
  });

  it("ne range une collection qu'une fois", () => {
    assert.equal(new Set(planned).size, planned.length);
  });
});

describe("pickSuccessor", () => {
  const members = [
    { userId: "a", role: "owner", joinedAt: "2026-01-01" },
    { userId: "b", role: "member", joinedAt: "2026-01-02" },
    { userId: "c", role: "admin", joinedAt: "2026-03-01" },
  ];

  it("préfère un administrateur, sinon le plus ancien", () => {
    assert.equal(pickSuccessor(members, "a"), "c");
    assert.equal(pickSuccessor(members.slice(0, 2), "a"), "b");
  });

  it("ne trouve personne dans un groupe d'une personne", () => {
    assert.equal(pickSuccessor(members.slice(0, 1), "a"), null);
  });
});

describe("pickOrganizer", () => {
  it("confie le tournoi à un arbitre quand il n'a plus d'organisateur", () => {
    assert.equal(pickOrganizer({ createdBy: "a", organizerIds: ["a"], judgeIds: ["a", "j"] }, "a"), "j");
  });

  it("ne change rien s'il reste un organisateur, ou s'il n'y a personne", () => {
    assert.equal(pickOrganizer({ createdBy: "a", organizerIds: ["b"], judgeIds: ["j"] }, "a"), null);
    assert.equal(pickOrganizer({ createdBy: "b", judgeIds: ["j"] }, "a"), null);
    assert.equal(pickOrganizer({ createdBy: "a" }, "a"), null);
  });
});

describe("deletedAccountEmail", () => {
  it("ne peut pas recevoir de code de connexion", () => {
    assert.match(deletedAccountEmail("abc"), /\.invalid$/);
  });
});
