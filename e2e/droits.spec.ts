import { ObjectId } from "mongodb";
import { expect, seedEvent, seedGame, seedLair, test } from "./fixtures";

test("les événements d'un lieu privé ne sortent pas des listes publiques", async ({ request, db, newPlayer }) => {
  const [owner, stranger] = [await newPlayer("proprio"), await newPlayer("passant")];
  const game = await seedGame(db);
  const lair = await seedLair(db, { owner: owner.id, gameId: game.id, private: true });
  const event = await seedEvent(db, { creator: owner.id, lairId: lair.id, gameName: game.name });
  // Le témoin : sans lui, une liste vide passerait pour une liste bien filtrée.
  const publicLair = await seedLair(db, { owner: owner.id, gameId: game.id });
  const witness = await seedEvent(db, { creator: owner.id, lairId: publicLair.id, gameName: game.name });

  // Une borne seule : ni limite au mois en cours, ni liste mise en cache.
  const upcoming = `/api/events?afterDate=${encodeURIComponent(new Date().toISOString())}`;
  expect(await (await request.get(upcoming)).text()).toContain(witness.name);

  for (const client of [request, stranger.request]) {
    const list = await client.get(upcoming);
    expect(list.ok()).toBe(true);
    expect(await list.text()).not.toContain(event.name);
    // La page part en flux : son statut est déjà envoyé, c'est son contenu qui compte.
    for (const path of [`/lairs/${lair.id}`, `/lairs/${lair.id}/events/new`]) {
      expect(await (await client.get(path)).text(), path).not.toContain(lair.name);
    }
    expect((await client.get(`/api/lairs/${lair.id}`)).status()).toBe(404);
  }
  expect(await (await owner.request.get(`/lairs/${lair.id}`)).text()).toContain(lair.name);
});

test("la liste masquée des inscrits reste masquée dans l'API", async ({ request, db, newPlayer }) => {
  const [owner, attendee, stranger] = [await newPlayer("orga"), await newPlayer("inscrite"), await newPlayer("passant")];
  const game = await seedGame(db);
  const lair = await seedLair(db, { owner: owner.id, gameId: game.id });
  const event = await seedEvent(db, {
    creator: owner.id,
    lairId: lair.id,
    gameName: game.name,
    participantsVisibility: "organizers",
    participants: [attendee.id],
    participantRegistrations: { [attendee.id]: "REGISTERED" },
  });

  for (const client of [request, stranger.request]) {
    expect(await (await client.get(`/api/events/${event.id}`)).text()).not.toContain(attendee.id);
  }
  expect(await (await owner.request.get(`/api/events/${event.id}`)).text()).toContain(attendee.id);
});

test("l'administration est fermée aux comptes ordinaires", async ({ page, newPlayer, browseAs }) => {
  await browseAs(page, await newPlayer("curieux"));
  await page.goto("/admin");
  await expect(page.getByRole("link", { name: "Utilisateurs" })).toHaveCount(0);

  await browseAs(page, await newPlayer("admin@e2e.test"));
  await page.goto("/admin");
  await expect(page.getByRole("link", { name: "Utilisateurs" }).first()).toBeVisible();
});

test("une page d'administration n'envoie rien à un visiteur", async ({ request, db, newPlayer }) => {
  const reason = `motif-${new ObjectId().toString()}`;
  await db.collection("reports").insertOne({
    status: "pending", contentType: "deck", contentId: new ObjectId().toString(), reason, reportedBy: new ObjectId(), createdAt: new Date(),
  });
  const [curious, admin] = [await newPlayer("curieux"), await newPlayer("admin@e2e.test")];
  // La réponse brute : la redirection du menu n'empêche pas la page de partir avec.
  for (const client of [request, curious.request]) {
    expect(await (await client.get("/admin/reports", { maxRedirects: 0 })).text()).not.toContain(reason);
  }
  expect(await (await admin.request.get("/admin/reports")).text()).toContain(reason);
});

test("supprimer son compte garde un tournoi jouable", async ({ db, newPlayer }) => {
  const [organizer, judge, leaving] = [await newPlayer("orga"), await newPlayer("arbitre"), await newPlayer("partant")];
  const tournament = async (status: string, played: boolean) => {
    const [tournamentId, playerId] = [new ObjectId(), new ObjectId()];
    await db.collection("tournaments").insertOne({
      _id: tournamentId, name: "Tournoi", status, createdBy: organizer.id, organizerIds: [], judgeIds: [judge.id], createdAt: new Date(),
    });
    await db.collection("tournament-players").insertOne({
      _id: playerId, tournamentId, userId: leaving.id, displayName: "Partant", status: "registered", syncKey: `cle-${playerId.toString()}`,
    });
    if (played) await db.collection("tournament-matches").insertOne({ tournamentId, players: [{ playerId: playerId.toString() }] });
    return { tournamentId, playerId };
  };
  const [untouched, playedDraft, running, over] = [
    await tournament("draft", false),
    await tournament("draft", true),
    await tournament("in-progress", true),
    await tournament("completed", true),
  ];

  expect((await leaving.request.delete("/api/users/me", { data: { confirm: true } })).ok()).toBe(true);
  const read = (entry: { playerId: ObjectId }) => db.collection("tournament-players").findOne({ _id: entry.playerId });
  expect(await read(untouched)).toBeNull();
  expect(await read(playedDraft)).toMatchObject({ displayName: "Compte supprimé", status: "dropped" });
  expect(await read(running)).toMatchObject({ displayName: "Compte supprimé", status: "dropped" });
  expect(await read(over)).toMatchObject({ displayName: "Compte supprimé", status: "registered" });

  // Son seul organisateur parti, un tournoi en cours revient à l'arbitre.
  expect((await organizer.request.delete("/api/users/me", { data: { confirm: true } })).ok()).toBe(true);
  const after = (entry: { tournamentId: ObjectId }) => db.collection("tournaments").findOne({ _id: entry.tournamentId });
  expect((await after(running))?.organizerIds).toEqual([judge.id]);
  expect((await after(over))?.organizerIds).toEqual([]);
});

test("supprimer son compte emporte un groupe resté seul et laisse les prêts des autres", async ({ db, newPlayer }) => {
  const [leaving, lender] = [await newPlayer("partante"), await newPlayer("preteuse")];
  const groupId = new ObjectId().toString();
  await db.collection("playGroups").insertOne({
    id: groupId, name: "Seule", ownerId: leaving.id, members: [{ userId: leaving.id, role: "owner", joinedAt: new Date().toISOString() }],
  });
  await db.collection("campaigns").insertOne({ name: "Campagne", playGroupId: groupId, gmUserId: leaving.id, status: "active", createdAt: new Date(), updatedAt: new Date() });
  await db.collection("collection-cards").insertOne({ playGroupId: new ObjectId(groupId), cardId: "x" });
  const lent = await db.collection("collection-cards").insertOne({ userId: new ObjectId(lender.id), cardId: "y", borrowedBy: "Partante" });
  await db.collection("collection-loans").insertOne({
    ownerType: "user", ownerId: new ObjectId(lender.id), borrowerUserId: new ObjectId(leaving.id), borrowerName: "Partante",
    entryId: lent.insertedId, returnedAt: null,
  });

  expect((await leaving.request.delete("/api/users/me", { data: { confirm: true } })).ok()).toBe(true);
  for (const [collection, filter] of [
    ["playGroups", { id: groupId }],
    ["campaigns", { playGroupId: groupId }],
    ["collection-cards", { playGroupId: new ObjectId(groupId) }],
  ] as const) {
    expect(await db.collection(collection).countDocuments(filter), collection).toBe(0);
  }
  expect(await db.collection("collection-cards").findOne({ _id: lent.insertedId })).toMatchObject({ borrowedBy: "Compte supprimé" });
});

test("supprimer son compte efface la personne et ferme sa session", async ({ page, db, newPlayer, browseAs }) => {
  const player = await newPlayer("partante");
  await browseAs(page, player);
  await page.goto("/account/delete");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("textbox").first().fill("SUPPRIMER");
  await page.getByRole("button", { name: /supprimer/i }).last().click();
  await expect.poll(async () => db.collection("user").countDocuments({ email: player.email })).toBe(0);
  expect(await (await player.request.get("/api/auth/get-session")).text()).toBe("null");
});

test("une page inconnue répond 404 avec son propre titre", async ({ page }) => {
  const response = await page.goto("/cette-page-n-existe-pas");
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle("Page introuvable - Joutes");
});

test("les decks privés d'un joueur ne se listent pas depuis l'API", async ({ request, db, newPlayer }) => {
  const [author, stranger] = [await newPlayer("autrice"), await newPlayer("passant")];
  const game = await seedGame(db);
  const [hidden, linked, shown] = [`Secret ${game.slug}`, `Lien ${game.slug}`, `Public ${game.slug}`];
  const now = new Date();
  await db.collection("decks").insertMany(
    [[hidden, "private"], [linked, "unlisted"], [shown, "public"]].map(([name, visibility]) => ({
      name, visibility, playerId: author.id, gameId: game.id, notes: `Notes ${name}`, favoritedBy: [], createdAt: now, updatedAt: now,
    })),
  );

  const queries = [
    `playerId=${author.id}`,
    `gameId=${game.id}&scope=mine`,
    `gameId=${game.id}&scope=mine&visibility=unlisted`,
    `gameId=${game.id}&scope=all`,
    `gameId=${game.id}&visibility=private`,
    `playerId=${author.id}&scope=mine&visibility=private&visibility=unlisted`,
  ];
  for (const query of queries) {
    for (const client of [request, stranger.request]) {
      const body = await (await client.get(`/api/decks?${query}`)).text();
      expect.soft(body, query).not.toContain(hidden);
      expect.soft(body, query).not.toContain(linked);
    }
  }
  const seen = await (await request.get(`/api/decks?playerId=${author.id}`)).text();
  expect(seen).toContain(shown);
  // Les notes d'un deck public restent l'aide-mémoire de son auteur.
  expect(seen).not.toContain(`Notes ${shown}`);
  expect(await (await request.get(`/decks/library?gameId=${game.id}`)).text()).not.toContain(`Notes ${shown}`);

  const own = await (await author.request.get(`/api/decks?scope=mine&gameId=${game.id}`)).text();
  for (const name of [hidden, linked, shown]) {
    expect(own).toContain(name);
  }
});
