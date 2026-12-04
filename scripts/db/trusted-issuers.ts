/**
 * Les émetteurs d'assertions ID-JAG de confiance (« auto-connect » des
 * organisations Claude) : `npm run oauth:issuers -- <commande>`.
 *
 *   list                              liste les émetteurs déclarés
 *   add <émetteur> --label "…"        ajoute (ou met à jour) un émetteur, actif
 *       [--client <client_id>]…       n'accepte que ces clients (répétable)
 *       [--domain <domaine>]…         n'accepte que ces domaines d'adresse (répétable)
 *       [--tenant <id>]               exige ce locataire (aud_tenant) dans l'assertion
 *       [--jwks <url>]                lit les clés là plutôt que par découverte
 *       [--no-create-users]           ne connecte que les comptes Joutes existants
 *   check <émetteur>                  vérifie que ses clés publiques se trouvent
 *   disable <émetteur> | enable <émetteur> | remove <émetteur>
 *
 * L'émetteur d'une organisation Claude se copie dans Claude : Paramètres de
 * l'organisation > Connecteurs > Joutes > Configuration > Auto-connect >
 * « Émis par Claude ». Il ressemble à `https://identity.anthropic.com/issuers/<id>`.
 *
 * Faire confiance à un émetteur, c'est laisser cette organisation connecter
 * ses membres aux comptes Joutes de leur adresse. La base visée est celle de
 * `MONGODB_URI`, lue dans l'environnement ou dans `.env.local` / `.env`.
 */

import { remoteKeyFor } from "../../lib/oauth/id-jag.ts";
import { trustedIssuers } from "../../lib/oauth/trusted-issuers.ts";

const [command, issuerArg, ...rest] = process.argv.slice(2);

function options(name: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < rest.length; i += 1) {
    if (rest[i] === `--${name}` && rest[i + 1]) values.push(rest[i + 1]);
  }
  return values;
}

function requireIssuer(): string {
  if (!issuerArg) {
    console.error("Émetteur manquant.");
    process.exit(1);
  }
  let url: URL;
  try {
    url = new URL(issuerArg);
  } catch {
    console.error(`« ${issuerArg} » n'est pas une adresse valide.`);
    process.exit(1);
  }
  if (url.protocol !== "https:") {
    console.error("Un émetteur s'écrit en https.");
    process.exit(1);
  }
  // L'émetteur se compare à l'octet près : on le garde tel qu'il a été copié.
  return issuerArg;
}

async function main() {
  const collection = trustedIssuers();
  switch (command) {
    case "list": {
      const all = await collection.find({}).sort({ createdAt: 1 }).toArray();
      if (all.length === 0) console.log("Aucun émetteur déclaré.");
      for (const t of all) {
        console.log(`${t.enabled ? "✓" : "✗"} ${t.issuer} — ${t.label}`);
        if (t.allowedClientIds?.length) console.log(`    clients : ${t.allowedClientIds.join(", ")}`);
        if (t.emailDomains?.length) console.log(`    domaines : ${t.emailDomains.join(", ")}`);
        if (t.tenant) console.log(`    locataire : ${t.tenant}`);
        if (t.jwksUri) console.log(`    clés : ${t.jwksUri}`);
        console.log(`    comptes créés : ${t.createUsers ? "oui" : "non"}`);
      }
      break;
    }
    case "add": {
      const issuer = requireIssuer();
      const label = options("label")[0];
      if (!label) {
        console.error("--label est obligatoire (pour qui est cet émetteur ?).");
        process.exit(1);
      }
      const now = new Date();
      await collection.updateOne(
        { issuer },
        {
          $set: {
            label,
            enabled: true,
            createUsers: !rest.includes("--no-create-users"),
            allowedClientIds: options("client"),
            emailDomains: options("domain").map((d) => d.toLowerCase()),
            tenant: options("tenant")[0] ?? null,
            jwksUri: options("jwks")[0] ?? null,
            updatedAt: now,
          },
          $setOnInsert: { issuer, createdAt: now },
        },
        { upsert: true }
      );
      console.log(`Émetteur enregistré : ${issuer}`);
      break;
    }
    case "check": {
      const issuer = requireIssuer();
      const trusted = (await collection.findOne({ issuer })) ?? { issuer };
      const keys = (await remoteKeyFor(trusted)) as Awaited<ReturnType<typeof remoteKeyFor>> & {
        reload?: () => Promise<void>;
        jwks?: () => { keys: unknown[] } | undefined;
      };
      await keys.reload?.();
      console.log(`Clés publiques trouvées : ${keys.jwks?.()?.keys.length ?? "?"}.`);
      break;
    }
    case "enable":
    case "disable": {
      const issuer = requireIssuer();
      const result = await collection.updateOne({ issuer }, { $set: { enabled: command === "enable", updatedAt: new Date() } });
      console.log(result.matchedCount ? `Émetteur ${command === "enable" ? "activé" : "désactivé"}.` : "Émetteur inconnu.");
      break;
    }
    case "remove": {
      const issuer = requireIssuer();
      const result = await collection.deleteOne({ issuer });
      console.log(result.deletedCount ? "Émetteur retiré." : "Émetteur inconnu.");
      break;
    }
    default:
      console.error("Commandes : list, add, check, enable, disable, remove (voir l'en-tête du script).");
      process.exit(1);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
