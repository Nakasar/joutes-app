import { expect, seedGame, test, type Player } from "./fixtures";

type Match = { id: string; tableNumber?: number; status: string; players: { playerId: string }[] };

async function ok<T>(response: Awaited<ReturnType<Player["request"]["get"]>>, status = 200): Promise<T> {
  expect(response.status(), await response.text()).toBe(status);
  return (await response.json()) as T;
}

test("un tournoi suisse, de la création au classement", async ({ page, db, newPlayer, browseAs }) => {
  const organizer = await newPlayer("orga");
  const players = await Promise.all(["a", "b", "c", "d"].map((name) => newPlayer(name)));
  const outsider = await newPlayer("curieux");
  const game = await seedGame(db);

  const { id } = await ok<{ id: string }>(
    await organizer.request.post("/api/tournaments", { data: { name: "Tournoi du vendredi", gameId: game.id } }),
    201,
  );
  const base = `/api/tournaments/${id}`;
  for (const player of players) {
    await ok(await organizer.request.post(`${base}/players`, { data: { identifier: player.email } }), 201);
  }
  const phase = await ok<{ id: string }>(
    await organizer.request.post(`${base}/phases`, { data: { name: "Suisse", type: "swiss", plannedRounds: 2 } }),
    201,
  );

  // Seule l'organisation lance une ronde.
  expect((await players[0].request.post(`${base}/phases/${phase.id}/rounds`)).status()).toBe(403);
  expect((await outsider.request.patch(base, { data: { name: "Volé" } })).status()).toBe(403);

  const opponents = new Map<string, Set<string>>();
  const wins = new Map<string, number>();
  for (let number = 1; number <= 2; number++) {
    const round = await ok<{ id: string; matches: Match[] }>(
      await organizer.request.post(`${base}/phases/${phase.id}/rounds`),
      201,
    );
    expect(round.matches).toHaveLength(2);
    for (const match of round.matches) {
      const [first, second] = match.players.map((entry) => entry.playerId);
      expect(opponents.get(first)?.has(second) ?? false, "revanche").toBe(false);
      opponents.set(first, (opponents.get(first) ?? new Set()).add(second));
      opponents.set(second, (opponents.get(second) ?? new Set()).add(first));
      await ok(
        await organizer.request.patch(`${base}/matches/${match.id}`, {
          data: { action: "report", games: [{ winnerId: first }] },
        }),
      );
      wins.set(first, (wins.get(first) ?? 0) + 1);
    }
  }

  const standings = await ok<{ standings?: { playerId: string; matchPoints: number }[] }>(
    await organizer.request.get(`${base}/standings`),
  );
  const rows = Array.isArray(standings) ? standings : (standings.standings ?? []);
  expect(rows).toHaveLength(4);
  // Trois points par victoire, du meilleur au moins bon.
  for (const row of rows) expect(row.matchPoints).toBe(3 * (wins.get(row.playerId) ?? 0));
  expect(rows.map((row) => row.matchPoints)).toEqual(rows.map((row) => row.matchPoints).sort((a, b) => b - a));

  // Un joueur voit son tournoi, et le classement de la phase.
  await browseAs(page, players[0]);
  await page.goto(`/tournaments/${id}/player/standings`);
  await expect(page.getByText("Tournoi du vendredi").first()).toBeVisible();
});

test("un joueur ne rapporte que ses propres matchs", async ({ newPlayer, db }) => {
  const organizer = await newPlayer("orga");
  const players = await Promise.all(["a", "b", "c", "d"].map((name) => newPlayer(name)));
  const game = await seedGame(db);
  const { id } = await ok<{ id: string }>(
    await organizer.request.post("/api/tournaments", { data: { name: "Tournoi", gameId: game.id } }),
    201,
  );
  const base = `/api/tournaments/${id}`;
  const entries = new Map<string, Player>();
  for (const player of players) {
    const entry = await ok<{ id: string }>(
      await organizer.request.post(`${base}/players`, { data: { identifier: player.email } }),
      201,
    );
    entries.set(entry.id, player);
  }
  const phase = await ok<{ id: string }>(
    await organizer.request.post(`${base}/phases`, { data: { name: "Suisse", type: "swiss" } }),
    201,
  );
  const round = await ok<{ matches: Match[] }>(await organizer.request.post(`${base}/phases/${phase.id}/rounds`), 201);

  const [mine, other] = round.matches;
  const me = mine.players[0].playerId;
  const report = (match: Match, winnerId: string) =>
    entries.get(me)!.request.patch(`${base}/matches/${match.id}`, { data: { action: "report", games: [{ winnerId }] } });
  expect((await report(other, other.players[0].playerId)).status()).toBe(403);
  expect((await report(mine, me)).status()).toBe(200);
});
