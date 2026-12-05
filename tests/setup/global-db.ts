import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { startLocalPostgres } from "../../scripts/lib/local-pg";
import { runMigrations, setRolePasswords } from "../../scripts/lib/migrate-lib";
import { TEST_ROLE_PASSWORDS } from "./constants";

declare module "vitest" {
  export interface ProvidedContext {
    dbPort: number;
    adminUrl: string;
  }
}

let stop: (() => Promise<void>) | undefined;
let dataRoot: string | undefined;

export default async function setup(project: TestProject) {
  dataRoot = mkdtempSync(path.join(os.tmpdir(), "hub-test-pg-"));
  const port = 55000 + Math.floor(Math.random() * 2000);
  const pg = await startLocalPostgres({ dataDir: path.join(dataRoot, "data"), port, database: "hub", persistent: false });
  stop = pg.stop;
  try {
    await runMigrations(pg.adminUrl);
    await setRolePasswords(pg.adminUrl, TEST_ROLE_PASSWORDS);
  } catch (error) {
    await pg.stop();
    rmSync(dataRoot, { recursive: true, force: true });
    throw error;
  }
  project.provide("dbPort", port);
  project.provide("adminUrl", pg.adminUrl);

  return async () => {
    await stop?.();
    if (dataRoot) rmSync(dataRoot, { recursive: true, force: true });
  };
}
