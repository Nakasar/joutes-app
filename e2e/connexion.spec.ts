import { expect, readLoginCode, test, uniqueEmail } from "./fixtures";

test("se connecter avec le code reçu par e-mail", async ({ page, db }) => {
  const email = uniqueEmail("nouvelle");
  await page.goto("/login?redirect=/account");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByRole("button", { name: "Recevoir un code" }).click();

  await expect(page.getByText(email)).toBeVisible();
  await page.getByLabel("Code de vérification").fill(await readLoginCode(db, email));
  await page.getByRole("button", { name: "Valider le code" }).click();

  await page.waitForURL("**/account");
  // Un compte neuf reçoit tout de suite son tag pseudo#1234.
  await expect
    .poll(async () => (await db.collection("user").findOne({ email }))?.discriminator)
    .toMatch(/^\d{4}$/);
});

test("un mauvais code est refusé, et on reste sur la page", async ({ page, db }) => {
  const email = uniqueEmail("etourdie");
  await page.goto("/login");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await expect(page.getByText(email)).toBeVisible();

  const wrong = (await readLoginCode(db, email)) === "000000" ? "111111" : "000000";
  await page.getByLabel("Code de vérification").fill(wrong);
  await page.getByRole("button", { name: "Valider le code" }).click();

  await expect(page.getByText("Code invalide. Veuillez réessayer.")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/login");
});

test("la redirection après connexion ne sort jamais du site", async ({ page, db }) => {
  const email = uniqueEmail("prudente");
  await page.goto("/login?redirect=https://exemple.test/vol");
  await page.getByLabel("Adresse e-mail").fill(email);
  await page.getByRole("button", { name: "Recevoir un code" }).click();
  await expect(page.getByText(email)).toBeVisible();
  await page.getByLabel("Code de vérification").fill(await readLoginCode(db, email));
  await page.getByRole("button", { name: "Valider le code" }).click();
  await page.waitForURL((url) => url.pathname === "/");
  expect(new URL(page.url()).hostname).toBe("localhost");
});

test("une page personnelle renvoie un visiteur à la connexion", async ({ page }) => {
  await page.goto("/account");
  await page.waitForURL("**/login**");
  await expect(page.getByRole("heading", { level: 1, name: "Connexion à Joutes" })).toBeVisible();
});
