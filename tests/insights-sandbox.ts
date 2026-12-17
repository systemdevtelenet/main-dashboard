// Local fixture only. No production database or model connections.
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { readFileSync } from "node:fs";
import {
  config,
  monitor,
  processJobs,
  type Provider,
} from "../insights/service";
import { configure, shift } from "../insights/metrics";
import type { Store } from "../insights/db";
async function run() {
  // Give the browser app a disposable analytics store with the same schema as the worker.
  const pg = await PGlite.create();
  await pg.exec(readFileSync("database/ai-insights.sql", "utf8"));
  const server = new PGLiteSocketServer({
    db: pg,
    port: 5498,
    host: "127.0.0.1",
  });
  await server.start();
  const db = pg as unknown as Store;
  const c = config.parse({ model: "fixture", debounce: 0, cooldown: 0 });
  // Echo the requested event and evidence IDs through a deterministic provider response.
  const provider: Provider = async (messages) => ({
    output: {
      schema_version: "1.0",
      findings: JSON.parse(messages[1].content).events.map(
        (e: { id: string; primary: { id: string } }) => ({
          event_id: e.id,
          evidence_ids: [e.primary.id],
          action: "verify",
          objective: "reliability",
          impact: "planning",
          owner: "Operations",
          interpretation: "information",
        }),
      ),
    },
    input: 500,
    outputTokens: 100,
  });
  let recovered = false;
  // Keep the account comparison stable while the organization attendance result changes.
  async function cycle() {
    const at = new Date().toISOString();
    await monitor(
      db,
      c,
      at,
      async (metrics, today) => {
        const evidence = configure()
          .filter(
            (m) =>
              (m.key === "qa" && m.scope === "JS") ||
              (m.key === "attendance" && m.scope === "Organization"),
          )
          .map((metric) => {
            const make = (end: string, value: number) => ({
              value,
              end,
              start: shift(end, -6),
              last: end,
              n: 120,
            });
            return {
              metric,
              now: make(
                shift(today, -1),
                metric.key === "qa" ? 81 : recovered ? 97 : 85,
              ),
              base: make(shift(today, -8), 97),
              trend: [],
            };
          });
        return { evidence, warnings: ["Isolated test data"] };
      },
      true,
    );
    console.log(await processJobs(db, c, at, provider));
  }
  await cycle();
  console.log("Ready. Send SIGUSR2 for a simulated recovery.");
  // The browser test controls publication so it can inspect the loading state first.
  process.on("SIGUSR2", () => {
    recovered = true;
    void cycle();
  });
  process.on("SIGINT", async () => {
    await server.stop();
    await pg.close();
    process.exit(0);
  });
}
run().catch((err) => {
  console.error(err);
  process.exit(1);
});
