import { randomUUID } from "node:crypto";
import { test as base, expect, type APIRequestContext, type Page } from "@playwright/test";
import { MongoClient, ObjectId, type Db } from "mongodb";
import { E2E_BASE_URL, E2E_MONGODB_URI } from "./env";

/** Une personne connectée : son compte, et de quoi appeler l'API en son nom. */
export type Player = { id: string; email: string; request: APIRequestContext };

type Fixtures = {
  /** Connecte une nouvelle personne et rend son accès à l'API. */
  newPlayer: (name: string) => Promise<Player>;
  /** Connecte le navigateur du test avec la session d'une personne. */
  browseAs: (page: Page, player: Player) => Promise<void>;
};

/** Le code de connexion que la personne aurait reçu par e-mail. */
export async function readLoginCode(db: Db, email: string): Promise<string> {
  const row = await db
    .collection("verification")
    .findOne({ identifier: `sign-in-otp-${email}` }, { sort: { createdAt: -1 } });
  if (!row) throw new Error(`Aucun code de connexion pour ${email}`);
  return String(row.value).split(":")[0];
}

export const uniqueEmail = (name: string) => `${name}-${randomUUID().slice(0, 8)}@e2e.test`;

export const test = base.extend<Fixtures, { db: Db }>({
  db: [
    async ({}, provide) => {
      const client = await MongoClient.connect(E2E_MONGODB_URI);
      await provide(client.db());
      await client.close();
    },
    { scope: "worker" },
  ],

  newPlayer: async ({ db, playwright }, provide) => {
    const contexts: APIRequestContext[] = [];
    await provide(async (name) => {
      const email = name.includes("@") ? name : uniqueEmail(name);
      const request = await playwright.request.newContext({
        baseURL: E2E_BASE_URL,
        extraHTTPHeaders: {
          origin: E2E_BASE_URL,
          // La limite de tentatives se compte par adresse : une par personne.
          "x-forwarded-for": `10.${[0, 0, 0].map(() => Math.floor(Math.random() * 250) + 1).join(".")}`,
        },
      });
      contexts.push(request);

      const sent = await request.post("/api/auth/email-otp/send-verification-otp", {
        data: { email, type: "sign-in" },
      });
      expect(sent.status(), "envoi du code").toBe(200);
      const signedIn = await request.post("/api/auth/sign-in/email-otp", {
        data: { email, otp: await readLoginCode(db, email) },
      });
      expect(signedIn.status(), "connexion").toBe(200);
      const { user } = (await signedIn.json()) as { user: { id: string } };
      return { id: user.id, email, request };
    });
    await Promise.all(contexts.map((context) => context.dispose()));
  },

  browseAs: async ({}, provide) => {
    await provide(async (page, player) => {
      const { cookies } = await player.request.storageState();
      await page.context().clearCookies();
      await page.context().addCookies(cookies);
    });
  },
});

export { expect };

/** Un jeu, avec ce qu'il faut pour qu'un événement et un tournoi s'y rattachent. */
export async function seedGame(db: Db) {
  const _id = new ObjectId();
  const slug = `jeu-${_id.toString().slice(-6)}`;
  await db.collection("games").insertOne({ _id, name: `Jeu ${slug}`, slug, type: "TCG", description: "" });
  return { id: _id.toString(), slug, name: `Jeu ${slug}` };
}

export async function seedLair(db: Db, options: { owner: string; private?: boolean; gameId: string }) {
  const _id = new ObjectId();
  const name = `Lieu ${_id.toString().slice(-6)}`;
  await db.collection("lairs").insertOne({
    _id,
    name,
    owners: [options.owner],
    games: [new ObjectId(options.gameId)],
    address: "1 rue du Test",
    ...(options.private ? { isPrivate: true } : {}),
  });
  return { id: _id.toString(), name };
}

export async function seedEvent(
  db: Db,
  event: { creator: string; lairId: string; gameName: string } & Record<string, unknown>,
) {
  const { creator, ...rest } = event;
  const id = randomUUID();
  const start = new Date(Date.now() + 5 * 24 * 3600_000);
  const name = `Événement ${id.slice(0, 6)}`;
  await db.collection("events").insertOne({
    id,
    name,
    startDateTime: start.toISOString(),
    endDateTime: new Date(start.getTime() + 4 * 3600_000).toISOString(),
    status: "available",
    addedBy: "USER",
    creatorId: creator,
    allowJoin: true,
    participants: [],
    participantRegistrations: {},
    ...rest,
  });
  return { id, name };
}
