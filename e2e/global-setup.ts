import { execFileSync } from "node:child_process";
import { MongoClient } from "mongodb";
import { assertDisposableDatabase, E2E_MONGODB_URI } from "./env";

/** Repart d'une base vide, avec les vrais index : certaines écritures les exigent. */
export default async function globalSetup() {
  assertDisposableDatabase(E2E_MONGODB_URI);
  const client = await MongoClient.connect(E2E_MONGODB_URI);
  await client.db().dropDatabase();
  await client.close();

  execFileSync("npm", ["run", "--silent", "indexes"], {
    env: { ...process.env, MONGODB_URI: E2E_MONGODB_URI },
    stdio: "pipe",
  });
}
