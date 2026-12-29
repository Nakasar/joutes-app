import { expect, seedGame, test } from "./fixtures";

test("la barre mène d'un panneau à la page, et marque la rubrique", async ({ page, db, newPlayer, browseAs }) => {
  await seedGame(db);
  await browseAs(page, await newPlayer("barre"));
  await page.goto("/");

  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  await expect(nav.getByRole("listitem")).toHaveText(["Jeux", "Évènements", "Lieux", "Mon espace", "Social"]);

  await nav.getByRole("button", { name: "Mon espace" }).click();
  const panel = page.getByRole("dialog", { name: "Mon espace" });
  await panel.getByRole("link", { name: "Listes de souhaits" }).click();
  await page.waitForURL("**/wishlists");
  await expect(panel).toBeHidden();
  await expect(nav.locator("[aria-current]")).toHaveText("Mon espace");

  // Échap referme et rend la main au bouton.
  await nav.getByRole("button", { name: "Social" }).click();
  await expect(page.getByRole("dialog", { name: "Social" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nav.getByRole("button", { name: "Social" })).toBeFocused();

  await page.getByRole("button", { name: "Créer", exact: true }).click();
  await page.getByRole("menuitem", { name: "Un deck" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
});

test("un visiteur découvre Joutes, sans espace personnel", async ({ page }) => {
  await page.goto("/lairs");
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  await expect(nav.getByRole("listitem")).toHaveText(["Jeux", "Évènements", "Lieux", "Découvrir Joutes"]);
  await expect(nav.locator("[aria-current=page]")).toHaveText("Lieux");
  await expect(page.getByRole("button", { name: "Créer", exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Langue : Français" }).click();
  await page.getByRole("menuitemradio", { name: "English" }).click();
  await page.waitForURL("**/en/lairs");
  await page.getByRole("button", { name: "Language : English" }).click();
  await page.getByRole("menuitemradio", { name: "Français" }).click();
  await page.waitForURL((url) => url.pathname === "/lairs");
});

test("la barre, le fil d'Ariane et le pied de page ne préchargent rien avant le survol", async ({ page, db }) => {
  const game = await seedGame(db);
  const prefetched: string[] = [];
  page.on("request", (request) => {
    if (request.headers()["next-router-prefetch"]) prefetched.push(new URL(request.url()).pathname);
  });
  await page.goto(`/games/${game.slug}/cards`);

  const footer = page.getByRole("contentinfo");
  const pricing = footer.locator('a[href="/pricing"]');
  await pricing.scrollIntoViewIfNeeded();
  await page.waitForLoadState("networkidle");
  expect(prefetched).toEqual([]);

  await pricing.hover();
  await expect.poll(() => prefetched).toContain("/pricing");
  await pricing.click();
  await page.waitForURL("**/pricing");
});

test.describe("sur téléphone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("les onglets ouvrent leur volet et passent de l'un à l'autre", async ({ page, newPlayer, browseAs }) => {
    await browseAs(page, await newPlayer("mobile"));
    await page.goto("/");

    const tabs = page.getByRole("navigation", { name: "Navigation principale" });
    await expect(tabs.getByRole("listitem")).toHaveText(["Accueil", "Jeux", "Évènements", "Mon espace", "Social"]);

    await tabs.getByRole("button", { name: "Mon espace" }).tap();
    await expect(page.getByRole("dialog", { name: "Mon espace" })).toBeVisible();
    await tabs.getByRole("button", { name: "Évènements" }).tap();
    await expect(page.getByRole("dialog")).toHaveAccessibleName("Évènements");

    // Toucher de nouveau l'onglet referme son volet.
    await tabs.getByRole("button", { name: "Évènements" }).tap();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await tabs.getByRole("button", { name: "Évènements" }).tap();
    await page.getByRole("dialog").getByRole("link", { name: "Lieux de jeu" }).tap();
    await page.waitForURL("**/lairs");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
