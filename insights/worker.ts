import { createClient } from "@supabase/supabase-js";
import { postgres } from "./db";
import { collect, measure } from "./sources";
import { config, monitor, processJobs } from "./service";
import { groq } from "./reasoning";
import { setTimeout as sleep } from "node:timers/promises";
import { randomUUID } from "node:crypto";

async function main() {
  const env = process.env;
  const local = process.argv.includes("--local");
  if (
    (!local && !env.INSIGHTS_DATABASE_URL) ||
    !env.SUPABASE_URL ||
    !env.SUPABASE_SERVICE_ROLE_KEY
  )
    throw Error("configuration");
  const c = config.parse(JSON.parse(env.INSIGHTS_CONFIG ?? "{}"));
  // The local model setting opts into analysis unless AI was explicitly disabled.
  if (local) {
    c.model = env.INSIGHTS_LOCAL_MODEL?.trim() || "";
    c.strongModel = "";
    env.INSIGHTS_AI_ENABLED =
      c.model && env.INSIGHTS_AI_ENABLED !== "false" ? "true" : "false";
  }
  // Continue collecting measurements when the requested provider is missing credentials or a model.
  if (env.INSIGHTS_AI_ENABLED === "true" && (!env.GROQ_API_KEY || !c.model)) {
    env.INSIGHTS_AI_ENABLED = "false";
    console.error(
      JSON.stringify({ error: "model_unconfigured", monitoring: true }),
    );
  }
  const db = local
    ? await (await import("./local-worker")).localStore()
    : postgres(env.INSIGHTS_DATABASE_URL!);
  const source = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (url, init) =>
        fetch(url, {
          ...init,
          signal: AbortSignal.timeout(15000),
          redirect: "error",
        }),
    },
  });
  // Interrupt the idle wait on shutdown and let the current cycle finish before closing storage.
  const stop = new AbortController();
  for (const signal of ["SIGINT", "SIGTERM"])
    process.on(signal, () => {
      stop.abort();
    });
  // Recheck persisted snapshots when a local worker loads updated calculation code.
  let recheck = local && process.argv.includes("--if-needed");
  try {
    do {
      const correlation = randomUUID();
      const tick = Date.now();
      try {
        // The scheduler decides whether this tick needs a source read and how much history to reload.
        const result = await monitor(
          db,
          c,
          new Date().toISOString(),
          async (metrics, day, clock, full) =>
            measure(
              await collect(source, day, full),
              metrics,
              day,
              clock,
              c.zone,
            ),
          recheck,
        );
        recheck = false;
        if (result) console.log(JSON.stringify({ correlation, ...result }));
        // Pending analysis can run even when the next monitoring check is not due yet.
        if (env.INSIGHTS_AI_ENABLED === "true") {
          const job = await processJobs(db, c, new Date().toISOString(), groq);
          if (job) console.log(JSON.stringify({ correlation, ...job }));
        }
      } catch {
        console.error(JSON.stringify({ correlation, error: "cycle_failed" }));
      }
      if (process.argv.includes("--once")) break;
      // Subtract processing time so short cycles keep the same polling cadence.
      await sleep(Math.max(0, 15000 - (Date.now() - tick)), undefined, {
        signal: stop.signal,
      }).catch((error) => {
        if (!stop.signal.aborted) throw error;
      });
    } while (!stop.signal.aborted);
  } finally {
    await db.close();
  }
}
main().catch((error) => {
  // Development startup may find an existing worker already serving this project.
  if (process.argv.includes("--if-needed") && error.code === "EADDRINUSE") {
    console.log("AI Insights local worker already running.");
    return;
  }
  console.error(
    "AI Insights worker failed to initialize. Check configuration.",
  );
  process.exitCode = 1;
});
