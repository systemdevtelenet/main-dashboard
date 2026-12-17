// Linux development only. Nothing is installed in the source Supabase project.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createServer } from "node:net";
import { localDirectory, privateDirectory, socketName } from "./local-path";
import type { Store } from "./db";

export async function localStore() {
  // Refuse local storage when production or remote connection settings are present.
  if (
    process.platform !== "linux" ||
    process.env.NODE_ENV === "production" ||
    process.env.INSIGHTS_DATABASE_URL ||
    process.env.INSIGHTS_READ_URL
  )
    throw Error("Local mode unavailable");
  const dir = localDirectory();
  mkdirSync(dir, { mode: 0o700, recursive: true });
  if (!privateDirectory(dir)) throw Error("Private directory required");
  // A Linux abstract socket provides a single-writer lock released even on SIGKILL.
  const lock = createServer((socket) => socket.destroy());
  await new Promise<void>((resolve, reject) => {
    lock.once("error", reject);
    lock.listen("\0" + dir, resolve);
  });
  lock.unref();
  // Only the lock holder may replace a stale socket left by an interrupted worker.
  const path = join(dir, socketName);
  rmSync(path, { force: true });
  const pg = await PGlite.create(join(dir, "state"));
  const socket = new PGLiteSocketServer({ db: pg, path, maxConnections: 8 });
  try {
    // Initialize the analytics schema before allowing the dashboard to connect.
    await pg.exec(readFileSync("database/ai-insights.sql", "utf8"));
    await socket.start();
  } catch (error) {
    await pg.close();
    lock.close();
    throw error;
  }
  return {
    query: pg.query.bind(pg),
    transaction: pg.transaction.bind(pg),
    // Stop readers before closing the database and releasing the writer lock.
    async close() {
      await socket.stop();
      await pg.close();
      lock.close();
    },
  } as Store & { close(): Promise<void> };
}
