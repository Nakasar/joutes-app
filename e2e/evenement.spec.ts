import { expect, seedEvent, seedGame, seedLair, test } from "./fixtures";

test("s'inscrire à un événement puis libérer sa place", async ({ page, db, newPlayer, browseAs }) => {
  const [organizer, alice, bob] = [await newPlayer("orga"), await newPlayer("alice"), await newPlayer("bob")];
  const game = await seedGame(db);
  const lair = await seedLair(db, { owner: organizer.id, gameId: game.id });
  const event = await seedEvent(db, {
    creator: organizer.id,
    lairId: lair.id,
    gameName: game.name,
    maxParticipants: 1,
  });

  await browseAs(page, alice);
  await page.goto(`/events/${event.id}`);
  await expect(page.getByRole("heading", { level: 1, name: event.name })).toBeVisible();
  await page.getByRole("button", { name: "S'inscrire", exact: true }).first().click();
  await expect(page.getByText("Vous êtes inscrit").first()).toBeVisible();

  // La seule place est prise : la suivante est refusée, et l'API dit pourquoi.
  const refused = await bob.request.post(`/api/events/${event.id}/registration`);
  expect(refused.status()).toBe(409);
  expect(await refused.json()).toMatchObject({ full: true });

  await page.getByRole("button", { name: "Se désinscrire" }).first().click();
  await page.getByRole("button", { name: "Me désinscrire" }).first().click();
  await expect(page.getByText("Vous êtes inscrit")).toHaveCount(0);

  const accepted = await bob.request.post(`/api/events/${event.id}/registration`);
  expect(accepted.status()).toBe(200);
  const stored = await db.collection("events").findOne({ id: event.id });
  expect(stored?.participants).toEqual([bob.id]);
});

test("deux inscriptions simultanées ne prennent pas la même dernière place", async ({ db, newPlayer }) => {
  const organizer = await newPlayer("orga");
  const players = await Promise.all(["a", "b", "c"].map((name) => newPlayer(name)));
  const game = await seedGame(db);
  const lair = await seedLair(db, { owner: organizer.id, gameId: game.id });
  const event = await seedEvent(db, {
    creator: organizer.id,
    lairId: lair.id,
    gameName: game.name,
    maxParticipants: 1,
  });

  const statuses = await Promise.all(
    players.map(async (player) => (await player.request.post(`/api/events/${event.id}/registration`)).status()),
  );
  expect(statuses.sort()).toEqual([200, 409, 409]);
});

test("un visiteur ne peut pas s'inscrire", async ({ request, db, newPlayer }) => {
  const organizer = await newPlayer("orga");
  const game = await seedGame(db);
  const lair = await seedLair(db, { owner: organizer.id, gameId: game.id });
  const event = await seedEvent(db, { creator: organizer.id, lairId: lair.id, gameName: game.name });
  expect((await request.post(`/api/events/${event.id}/registration`)).status()).toBe(401);
});
