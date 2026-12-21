import { expect, seedEvent, seedGame, seedLair, test } from "./fixtures";

test("les événements d'un lieu privé ne sortent pas des listes publiques", async ({ request, db, newPlayer }) => {
  const [owner, stranger] = [await newPlayer("proprio"), await newPlayer("passant")];
  const game = await seedGame(db);
  const lair = await seedLair(db, { owner: owner.id, gameId: game.id, private: true });
  const event = await seedEvent(db, { creator: owner.id, lairId: lair.id, gameName: game.name });

  for (const client of [request, stranger.request]) {
    const list = await client.get("/api/events");
    expect(list.ok()).toBe(true);
    expect(await list.text()).not.toContain(event.name);
    // La page part en flux : son statut est déjà envoyé, c'est son contenu qui compte.
    expect(await (await client.get(`/lairs/${lair.id}`)).text()).not.toContain(lair.name);
    expect((await client.get(`/api/lairs/${lair.id}`)).status()).toBe(404);
  }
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
