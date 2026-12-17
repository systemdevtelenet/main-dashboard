import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "../insights/api";
import { postgres, type SQL } from "../insights/db";
import { localStore } from "../insights/local-worker";
import { localReader } from "../insights/local-path";
import { config, monitor } from "../insights/service";

// Hold authentication constant while testing storage discovery and availability.
const briefing = (db: SQL | null) =>
  serve(
    new Request("http://localhost/api/ai-insights/briefing"),
    ["briefing"],
    async () => "a".repeat(64),
    () => db,
  );

test("missing configuration reports an empty briefing while a database fault remains a 503", async () => {
  const result = await briefing(null);
  assert.equal(result.status, 200);
  const data = await result.json();
  assert.equal(data.status, "Monitoring not configured");
  assert.deepEqual(data.top, []);
  assert.equal(data.checked, null);
  assert.equal(
    (
      await briefing({
        query: async () => {
          throw Error("database");
        },
      })
    ).status,
    503,
  );
});

test(
  "development worker persists checks across restarts and never opens a production fallback",
  { skip: process.platform !== "linux" },
  async (t) => {
    // Redirect local state to an isolated home for both simulated worker lifetimes.
    const home = await mkdtemp(join(tmpdir(), "ctnp-worker-"));
    const before = process.env;
    process.env = {
      ...before,
      HOME: home,
      NODE_ENV: "development",
      SUPABASE_URL: "https://example.test",
      INSIGHTS_DATABASE_URL: "",
      INSIGHTS_READ_URL: "",
      INSIGHTS_AI_ENABLED: "false",
    };
    t.after(async () => {
      process.env = before;
      await rm(home, { recursive: true, force: true });
    });
    assert.equal(localReader(), undefined);
    // Write a run on the first pass and read it back after reopening the store.
    for (let i = 0; i < 2; i++) {
      const store = await localStore();
      try {
        const dir = localReader();
        assert.ok(dir);
        await assert.rejects(localStore(), { code: "EADDRINUSE" });
        const reader = postgres({ socketDirectory: dir });
        try {
          if (!i)
            await monitor(
              store,
              config.parse({}),
              new Date().toISOString(),
              async () => ({ evidence: [], warnings: [] }),
            );
          const res = await briefing(reader);
          assert.equal(res.status, 200);
          const data = await res.json();
          assert.ok(data.checked);
          assert.equal(data.status, "Monitoring only");
          // Even an existing socket must be ignored in production mode.
          Object.assign(process.env, { NODE_ENV: "production" });
          assert.equal(localReader(), undefined);
          await assert.rejects(localStore(), /unavailable/);
          Object.assign(process.env, { NODE_ENV: "development" });
        } finally {
          await reader.close();
        }
      } finally {
        await store.close();
      }
    }
  },
);
